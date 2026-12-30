"""Per-user encrypted AI provider connections.

Keys are write-only: they are encrypted with AES-256-GCM before storage and
only a masked suffix (last 4 characters) is ever returned by the API.
"""

import re
import time
from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    SecretStr,
    field_validator,
    model_validator,
)

from app.auth import CurrentUser, get_current_user
from app.connection_store import ConnectionLabelConflict, ConnectionStore
from app.crypto import ConnectionCipher, DecryptionError, EncryptedSecret, connection_aad
from app.deps import (
    ProviderFactory,
    get_connection_cipher,
    get_connection_store,
    get_provider_factory,
)
from app.models import Connection
from app.prompt_builder import GamePrompt
from app.providers.base import ProviderError, ProviderRequest
from app.providers.registry import (
    PRESETS,
    list_provider_presets,
    validate_provider_config,
)

router = APIRouter(prefix="/api/connections", tags=["connections"])
providers_router = APIRouter(prefix="/api/providers", tags=["providers"])

CONNECTION_TEST_TIMEOUT_SECONDS = 15.0
# Small but not tiny: reasoning models can spend output budget on hidden
# reasoning before writing the short JSON answer, so 16 tokens can return an
# empty content string (e.g. FreeAI auto/coding:free).
CONNECTION_TEST_MAX_TOKENS = 1024
_LABEL_CONFLICT_DETAIL = "You already have a connection with this label for this provider."
_TEST_PROMPT = GamePrompt(
    idea="connection test",
    system=(
        "You are checking an API connection. Reply with a tiny JSON object "
        'like {"ok": true} and nothing else.'
    ),
    user='Reply with JSON: {"ok": true}.',
)
_CONTROL_AND_SPACE_RE = re.compile(r"[\x00-\x1f\x7f\s]+")
_WHITESPACE_OR_CONTROL_RE = re.compile(r"[\x00-\x1f\x7f\s]")

ConnectionStatus = Literal["untested", "ok", "failed"]


def _clean_label(value: str) -> str:
    cleaned = _CONTROL_AND_SPACE_RE.sub(" ", value).strip()
    if not 1 <= len(cleaned) <= 64:
        raise ValueError("Label must be 1-64 characters.")
    return cleaned


def _clean_model(value: str) -> str:
    cleaned = value.strip()
    if not 1 <= len(cleaned) <= 128:
        raise ValueError("Model must be 1-128 characters.")
    if _WHITESPACE_OR_CONTROL_RE.search(cleaned):
        raise ValueError("Model must not contain spaces or control characters.")
    return cleaned


def _clean_optional_text(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


def _clean_api_key(value: SecretStr) -> SecretStr:
    raw = value.get_secret_value().strip()
    if not 8 <= len(raw) <= 512:
        raise ValueError("API key must be 8-512 characters.")
    if _WHITESPACE_OR_CONTROL_RE.search(raw):
        raise ValueError("API key must not contain spaces or control characters.")
    return SecretStr(raw)


class ConnectionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    provider: str = Field(min_length=1, max_length=32)
    label: str = Field(min_length=1, max_length=256)
    model: str = Field(min_length=1, max_length=256)
    api_key: SecretStr = Field(max_length=1024)
    account_id: str | None = Field(default=None, max_length=256)
    base_url: str | None = Field(default=None, max_length=512)

    @field_validator("provider")
    @classmethod
    def _provider(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if not cleaned:
            raise ValueError("Provider is required.")
        return cleaned

    @field_validator("label")
    @classmethod
    def _label(cls, value: str) -> str:
        return _clean_label(value)

    @field_validator("model")
    @classmethod
    def _model(cls, value: str) -> str:
        return _clean_model(value)

    @field_validator("api_key")
    @classmethod
    def _api_key(cls, value: SecretStr) -> SecretStr:
        return _clean_api_key(value)

    @field_validator("account_id", "base_url")
    @classmethod
    def _optional(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)


class ConnectionUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: str | None = Field(default=None, max_length=256)
    model: str | None = Field(default=None, max_length=256)
    api_key: SecretStr | None = Field(default=None, max_length=1024)
    account_id: str | None = Field(default=None, max_length=256)
    base_url: str | None = Field(default=None, max_length=512)

    @model_validator(mode="after")
    def _at_least_one_field(self) -> "ConnectionUpdate":
        if not self.model_fields_set:
            raise ValueError("Provide at least one field to update.")
        return self

    @field_validator("label")
    @classmethod
    def _label(cls, value: str | None) -> str:
        if value is None:
            raise ValueError("Label cannot be null.")
        return _clean_label(value)

    @field_validator("model")
    @classmethod
    def _model(cls, value: str | None) -> str:
        if value is None:
            raise ValueError("Model cannot be null.")
        return _clean_model(value)

    @field_validator("api_key")
    @classmethod
    def _api_key(cls, value: SecretStr | None) -> SecretStr:
        if value is None:
            raise ValueError("API key cannot be null.")
        return _clean_api_key(value)

    @field_validator("account_id", "base_url")
    @classmethod
    def _optional(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)


class ConnectionResponse(BaseModel):
    id: UUID
    provider: str
    label: str
    model: str
    account_id: str | None
    base_url: str | None
    api_key_masked: str
    key_last4: str
    status: ConnectionStatus
    last_tested_at: datetime | None
    last_test_error: str | None
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_record(cls, record: Connection) -> "ConnectionResponse":
        stored_status = record.last_test_status
        status_value: ConnectionStatus = (
            "ok" if stored_status == "ok" else "failed" if stored_status == "failed" else "untested"
        )
        return cls(
            id=record.id,
            provider=record.provider,
            label=record.label,
            model=record.model,
            account_id=record.account_id,
            base_url=record.base_url,
            api_key_masked=f"••••{record.key_last4}",
            key_last4=record.key_last4,
            status=status_value,
            last_tested_at=record.last_tested_at,
            last_test_error=record.last_test_error,
            created_at=record.created_at,
            updated_at=record.updated_at,
        )


class ConnectionTestResponse(BaseModel):
    ok: bool
    status: Literal["ok", "failed"]
    provider: str
    model: str
    latency_ms: int
    error_code: str | None = None
    message: str
    tested_at: datetime


class ProviderPresetResponse(BaseModel):
    id: str
    label: str
    family: str
    requires_account_id: bool
    requires_base_url: bool
    json_mode: bool
    models: list[str]


CurrentUserDep = Annotated[CurrentUser, Depends(get_current_user)]
StoreDep = Annotated[ConnectionStore, Depends(get_connection_store)]
CipherDep = Annotated[ConnectionCipher, Depends(get_connection_cipher)]
FactoryDep = Annotated[ProviderFactory, Depends(get_provider_factory)]


def _record_aad(record: Connection) -> bytes:
    return connection_aad(
        user_id=record.user_id,
        connection_id=str(record.id),
        provider=record.provider,
        version=record.encryption_version,
    )


def _not_found() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail="Connection not found.",
    )


def _config_error(exc: ProviderError) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        detail=str(exc),
    )


def _required(value: str | None, message: str) -> str:
    if value is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=message,
        )
    return value


def _required_secret(value: SecretStr | None) -> str:
    if value is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="API key cannot be null.",
        )
    return value.get_secret_value()


@router.get("", response_model=list[ConnectionResponse])
async def list_connections(
    current_user: CurrentUserDep,
    store: StoreDep,
) -> list[ConnectionResponse]:
    records = await store.list_for_user(current_user.id)
    return [ConnectionResponse.from_record(record) for record in records]


@router.post(
    "",
    response_model=ConnectionResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_connection(
    payload: ConnectionCreate,
    current_user: CurrentUserDep,
    store: StoreDep,
    cipher: CipherDep,
) -> ConnectionResponse:
    try:
        preset = validate_provider_config(
            payload.provider,
            model=payload.model,
            account_id=payload.account_id,
            base_url=payload.base_url,
        )
    except ProviderError as exc:
        raise _config_error(exc) from None

    connection_id = uuid4()
    api_key = payload.api_key.get_secret_value()
    secret = cipher.encrypt(
        api_key,
        aad=connection_aad(
            user_id=current_user.id,
            connection_id=str(connection_id),
            provider=preset.id,
            version=1,
        ),
    )
    now = datetime.now(UTC)
    record = Connection(
        id=connection_id,
        user_id=current_user.id,
        provider=preset.id,
        label=payload.label,
        model=payload.model,
        account_id=payload.account_id,
        base_url=payload.base_url,
        encrypted_key=secret.ciphertext,
        key_nonce=secret.nonce,
        key_last4=api_key[-4:],
        encryption_version=1,
        last_tested_at=None,
        last_test_status=None,
        last_test_error=None,
        created_at=now,
        updated_at=now,
    )
    try:
        saved = await store.add(record)
    except ConnectionLabelConflict:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=_LABEL_CONFLICT_DETAIL,
        ) from None
    return ConnectionResponse.from_record(saved)


@router.get("/{connection_id}", response_model=ConnectionResponse)
async def get_connection(
    connection_id: UUID,
    current_user: CurrentUserDep,
    store: StoreDep,
) -> ConnectionResponse:
    record = await store.get_for_user(current_user.id, connection_id)
    if record is None:
        raise _not_found()
    return ConnectionResponse.from_record(record)


@router.patch("/{connection_id}", response_model=ConnectionResponse)
async def update_connection(
    connection_id: UUID,
    payload: ConnectionUpdate,
    current_user: CurrentUserDep,
    store: StoreDep,
    cipher: CipherDep,
) -> ConnectionResponse:
    record = await store.get_for_user(current_user.id, connection_id)
    if record is None:
        raise _not_found()

    fields = payload.model_fields_set
    model_value = (
        _required(payload.model, "Model cannot be null.") if "model" in fields else record.model
    )
    account_id = payload.account_id if "account_id" in fields else record.account_id
    base_url = payload.base_url if "base_url" in fields else record.base_url

    if fields & {"model", "account_id", "base_url"}:
        try:
            validate_provider_config(
                record.provider,
                model=model_value,
                account_id=account_id,
                base_url=base_url,
            )
        except ProviderError as exc:
            raise _config_error(exc) from None

    if "label" in fields:
        record.label = _required(payload.label, "Label cannot be null.")
    record.model = model_value
    record.account_id = account_id
    record.base_url = base_url

    if "api_key" in fields:
        api_key = _required_secret(payload.api_key)
        secret = cipher.encrypt(api_key, aad=_record_aad(record))
        record.encrypted_key = secret.ciphertext
        record.key_nonce = secret.nonce
        record.key_last4 = api_key[-4:]

    if fields & {"api_key", "model", "account_id", "base_url"}:
        record.last_tested_at = None
        record.last_test_status = None
        record.last_test_error = None

    record.updated_at = datetime.now(UTC)
    try:
        saved = await store.save(record)
    except ConnectionLabelConflict:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=_LABEL_CONFLICT_DETAIL,
        ) from None
    return ConnectionResponse.from_record(saved)


@router.delete("/{connection_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_connection(
    connection_id: UUID,
    current_user: CurrentUserDep,
    store: StoreDep,
) -> Response:
    record = await store.get_for_user(current_user.id, connection_id)
    if record is None:
        raise _not_found()
    await store.delete(record)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{connection_id}/test", response_model=ConnectionTestResponse)
async def test_connection(
    connection_id: UUID,
    current_user: CurrentUserDep,
    store: StoreDep,
    cipher: CipherDep,
    factory: FactoryDep,
) -> ConnectionTestResponse:
    record = await store.get_for_user(current_user.id, connection_id)
    if record is None:
        raise _not_found()

    try:
        api_key = cipher.decrypt(
            EncryptedSecret(
                ciphertext=record.encrypted_key,
                nonce=record.key_nonce,
            ),
            aad=_record_aad(record),
        )
    except DecryptionError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Stored API key could not be decrypted. Save the key again.",
        ) from None

    tested_at = datetime.now(UTC)
    started = time.perf_counter()
    ok = False
    error_code: str | None = None
    model_used = record.model
    message = "Connection test failed."

    try:
        provider = factory(
            record.provider,
            api_key=api_key,
            model=record.model,
            account_id=record.account_id,
            base_url=record.base_url,
            session_id=str(record.id),
            timeout=CONNECTION_TEST_TIMEOUT_SECONDS,
        )
        result = await provider.generate(
            ProviderRequest(
                prompt=_TEST_PROMPT,
                model=record.model,
                max_tokens=CONNECTION_TEST_MAX_TOKENS,
            )
        )
    except ProviderError as exc:
        error_code = exc.code
        message = str(exc)
    else:
        ok = True
        model_used = result.model or record.model
        label = PRESETS[record.provider].label if record.provider in PRESETS else record.provider
        message = f"{label} connection works."

    latency_ms = max(0, int((time.perf_counter() - started) * 1000))
    record.last_tested_at = tested_at
    record.last_test_status = "ok" if ok else "failed"
    record.last_test_error = None if ok else (message[:255] or "Connection test failed.")
    record.updated_at = tested_at
    saved = await store.save(record)

    return ConnectionTestResponse(
        ok=ok,
        status="ok" if ok else "failed",
        provider=saved.provider,
        model=model_used,
        latency_ms=latency_ms,
        error_code=error_code,
        message=message,
        tested_at=tested_at,
    )


@providers_router.get("", response_model=list[ProviderPresetResponse])
async def list_providers(
    _: CurrentUserDep,
) -> list[ProviderPresetResponse]:
    return [
        ProviderPresetResponse(
            id=preset.id,
            label=preset.label,
            family=preset.family,
            requires_account_id=preset.requires_account_id,
            requires_base_url=preset.requires_base_url,
            json_mode=preset.json_mode,
            models=list(preset.models),
        )
        for preset in list_provider_presets()
    ]
