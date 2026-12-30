from collections.abc import Iterator
from dataclasses import dataclass
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

from app.auth import CurrentUser, get_current_user
from app.config import Settings
from app.connection_store import ConnectionLabelConflict
from app.connections import CONNECTION_TEST_MAX_TOKENS, CONNECTION_TEST_TIMEOUT_SECONDS
from app.crypto import ConnectionCipher, DecryptionError, EncryptedSecret, connection_aad
from app.deps import get_connection_store
from app.main import create_app
from app.models import Connection
from app.providers.base import ProviderError, ProviderRequest, ProviderResult


def _unit_key(tag: str) -> str:
    """Throwaway provider-key strings for tests, never real key formats."""
    return "unit-test-" + tag


RAW_KEY = _unit_key("alpha-wxyz")
NEW_KEY = _unit_key("rotated-9876")
CIPHER_KEY = b"0123456789abcdef0123456789abcdef"
TEST_SETTINGS = Settings(
    _env_file=None,
    better_auth_url="http://auth.test",
    connections_encryption_key="MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=",
)


def clone_connection(row: Connection) -> Connection:
    return Connection(
        id=row.id,
        user_id=row.user_id,
        provider=row.provider,
        label=row.label,
        model=row.model,
        account_id=row.account_id,
        base_url=row.base_url,
        encrypted_key=bytes(row.encrypted_key),
        key_nonce=bytes(row.key_nonce),
        key_last4=row.key_last4,
        encryption_version=row.encryption_version,
        last_tested_at=row.last_tested_at,
        last_test_status=row.last_test_status,
        last_test_error=row.last_test_error,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


class FakeConnectionStore:
    def __init__(self) -> None:
        self.rows: dict[UUID, Connection] = {}

    async def list_for_user(self, user_id: str) -> list[Connection]:
        rows = [clone_connection(row) for row in self.rows.values() if row.user_id == user_id]
        rows.sort(key=lambda row: (row.created_at, str(row.id)), reverse=True)
        return rows

    async def get_for_user(self, user_id: str, connection_id: UUID) -> Connection | None:
        row = self.rows.get(connection_id)
        if row is None or row.user_id != user_id:
            return None
        return clone_connection(row)

    async def add(self, connection: Connection) -> Connection:
        self._ensure_unique(connection)
        stored = clone_connection(connection)
        self.rows[stored.id] = stored
        return clone_connection(stored)

    async def save(self, connection: Connection) -> Connection:
        self._ensure_unique(connection)
        stored = clone_connection(connection)
        self.rows[stored.id] = stored
        return clone_connection(stored)

    async def delete(self, connection: Connection) -> None:
        self.rows.pop(connection.id, None)

    def _ensure_unique(self, connection: Connection) -> None:
        for row in self.rows.values():
            if row.id == connection.id:
                continue
            same_key = (row.user_id, row.provider, row.label) == (
                connection.user_id,
                connection.provider,
                connection.label,
            )
            if same_key:
                raise ConnectionLabelConflict


@dataclass
class FactoryCall:
    provider_id: str
    api_key: str
    model: str | None
    account_id: str | None
    base_url: str | None
    session_id: str | None
    timeout: float


class StaticProvider:
    name = "static"

    def __init__(
        self,
        *,
        result: ProviderResult | None = None,
        error: ProviderError | None = None,
    ) -> None:
        self.result = result or ProviderResult(
            text="OK",
            provider="openai",
            model="gpt-5.4-mini",
            input_tokens=5,
            output_tokens=1,
        )
        self.error = error
        self.requests: list[ProviderRequest] = []

    async def generate(self, request: ProviderRequest) -> ProviderResult:
        self.requests.append(request)
        if self.error is not None:
            raise self.error
        return self.result


class RecordingFactory:
    def __init__(self, provider: StaticProvider | None = None) -> None:
        self.calls: list[FactoryCall] = []
        self.provider = provider or StaticProvider()

    def __call__(
        self,
        provider_id: str,
        *,
        api_key: str,
        model: str | None = None,
        account_id: str | None = None,
        base_url: str | None = None,
        session_id: str | None = None,
        timeout: float = 45.0,
    ) -> StaticProvider:
        self.calls.append(
            FactoryCall(
                provider_id=provider_id,
                api_key=api_key,
                model=model,
                account_id=account_id,
                base_url=base_url,
                session_id=session_id,
                timeout=timeout,
            )
        )
        return self.provider


async def _current_user_from_header(request: Request) -> CurrentUser:
    return CurrentUser(
        id=request.headers.get("x-test-user", "user-1"),
        email="player@example.com",
    )


def make_app(
    store: FakeConnectionStore,
    factory: RecordingFactory | None = None,
    *,
    require_auth: bool = True,
) -> FastAPI:
    app = create_app(
        TEST_SETTINGS,
        connection_cipher=ConnectionCipher(CIPHER_KEY),
        provider_factory=factory or RecordingFactory(),
    )
    app.dependency_overrides[get_connection_store] = lambda: store
    if require_auth:
        app.dependency_overrides[get_current_user] = _current_user_from_header
    return app


@pytest.fixture
def store() -> FakeConnectionStore:
    return FakeConnectionStore()


@pytest.fixture
def factory() -> RecordingFactory:
    return RecordingFactory()


@pytest.fixture
def client(store: FakeConnectionStore, factory: RecordingFactory) -> Iterator[TestClient]:
    app = make_app(store, factory)
    with TestClient(app) as test_client:
        yield test_client


def payload(**overrides: Any) -> dict[str, Any]:
    data: dict[str, Any] = {
        "provider": "openai",
        "label": "Personal OpenAI",
        "model": "gpt-5.4-mini",
        "api_key": RAW_KEY,
    }
    data.update(overrides)
    return data


def headers(user_id: str = "user-1") -> dict[str, str]:
    return {"x-test-user": user_id}


def create_connection(
    client: TestClient,
    *,
    user_id: str = "user-1",
    **overrides: Any,
) -> dict[str, Any]:
    response = client.post(
        "/api/connections",
        json=payload(**overrides),
        headers=headers(user_id),
    )
    assert response.status_code == 201, response.text
    body: dict[str, Any] = response.json()
    return body


def decrypt_row(store: FakeConnectionStore, connection_id: str, user_id: str = "user-1") -> str:
    row = store.rows[UUID(connection_id)]
    cipher = ConnectionCipher(CIPHER_KEY)
    return cipher.decrypt(
        EncryptedSecret(ciphertext=row.encrypted_key, nonce=row.key_nonce),
        aad=connection_aad(
            user_id=user_id,
            connection_id=str(row.id),
            provider=row.provider,
            version=row.encryption_version,
        ),
    )


def test_connections_and_providers_require_authentication(
    store: FakeConnectionStore,
) -> None:
    app = make_app(store, require_auth=False)
    with TestClient(app) as client:
        for method, path in [
            ("get", "/api/connections"),
            ("post", "/api/connections"),
            ("get", f"/api/connections/{uuid4()}"),
            ("patch", f"/api/connections/{uuid4()}"),
            ("delete", f"/api/connections/{uuid4()}"),
            ("post", f"/api/connections/{uuid4()}/test"),
            ("get", "/api/providers"),
        ]:
            response = client.request(method.upper(), path)
            assert response.status_code == 401, path
            assert response.headers["www-authenticate"] == "Bearer"
    assert store.rows == {}


def test_create_connection_encrypts_key_and_returns_only_masked_suffix(
    client: TestClient,
    store: FakeConnectionStore,
) -> None:
    response = client.post("/api/connections", json=payload(), headers=headers())

    assert response.status_code == 201
    data = response.json()
    assert data["provider"] == "openai"
    assert data["label"] == "Personal OpenAI"
    assert data["model"] == "gpt-5.4-mini"
    assert data["api_key_masked"] == "••••wxyz"
    assert data["key_last4"] == "wxyz"
    assert data["status"] == "untested"
    assert data["last_tested_at"] is None
    assert data["last_test_error"] is None
    assert "api_key" not in data
    assert "encrypted_key" not in data
    assert "key_nonce" not in data
    assert RAW_KEY not in response.text
    assert "wxyz" in data["api_key_masked"]

    row = store.rows[UUID(data["id"])]
    assert row.user_id == "user-1"
    assert row.encrypted_key != RAW_KEY.encode()
    assert RAW_KEY.encode() not in row.encrypted_key
    assert len(row.key_nonce) == 12
    assert row.key_last4 == "wxyz"
    assert decrypt_row(store, data["id"]) == RAW_KEY


def test_same_key_encrypts_with_unique_nonce_each_time(
    client: TestClient,
    store: FakeConnectionStore,
) -> None:
    first = create_connection(client)
    second = create_connection(client, label="Work OpenAI")

    row_one = store.rows[UUID(first["id"])]
    row_two = store.rows[UUID(second["id"])]
    assert row_one.key_nonce != row_two.key_nonce
    assert row_one.encrypted_key != row_two.encrypted_key
    assert decrypt_row(store, first["id"]) == RAW_KEY
    assert decrypt_row(store, second["id"]) == RAW_KEY


def test_ciphertext_is_bound_to_user_and_connection(
    client: TestClient,
    store: FakeConnectionStore,
) -> None:
    created = create_connection(client)
    row = store.rows[UUID(created["id"])]
    cipher = ConnectionCipher(CIPHER_KEY)
    secret = EncryptedSecret(ciphertext=row.encrypted_key, nonce=row.key_nonce)

    with pytest.raises(DecryptionError):
        cipher.decrypt(
            secret,
            aad=connection_aad(
                user_id="user-2",
                connection_id=str(row.id),
                provider="openai",
            ),
        )
    with pytest.raises(DecryptionError):
        cipher.decrypt(
            secret,
            aad=connection_aad(
                user_id="user-1",
                connection_id=str(uuid4()),
                provider="openai",
            ),
        )


def test_list_and_get_are_scoped_to_the_current_user(
    client: TestClient,
    store: FakeConnectionStore,
) -> None:
    mine = create_connection(client)
    create_connection(client, provider="gemini", label="Gemini", model="gemini-3.8-flash")
    theirs = create_connection(client, user_id="user-2")

    listed = client.get("/api/connections", headers=headers())
    assert listed.status_code == 200
    items = listed.json()
    assert {item["provider"] for item in items} == {"openai", "gemini"}
    assert RAW_KEY not in listed.text
    assert all("api_key" not in item for item in items)

    other_listed = client.get("/api/connections", headers=headers("user-2")).json()
    assert [item["id"] for item in other_listed] == [theirs["id"]]

    own = client.get(f"/api/connections/{mine['id']}", headers=headers())
    assert own.status_code == 200
    assert own.json()["id"] == mine["id"]

    for method, suffix, body in [
        ("GET", "", None),
        ("PATCH", "", {"label": "Hijacked"}),
        ("DELETE", "", None),
        ("POST", "/test", None),
    ]:
        response = client.request(
            method,
            f"/api/connections/{mine['id']}{suffix}",
            headers=headers("user-2"),
            json=body,
        )
        assert response.status_code == 404, (method, suffix)
    assert store.rows[UUID(mine["id"])].label == "Personal OpenAI"


def test_duplicate_label_is_conflict_only_for_same_user_and_provider(
    client: TestClient,
    store: FakeConnectionStore,
) -> None:
    create_connection(client, label="Main")

    duplicate = client.post(
        "/api/connections",
        json=payload(label="Main"),
        headers=headers(),
    )
    assert duplicate.status_code == 409
    assert "already have a connection with this label" in duplicate.json()["detail"]
    assert len(store.rows) == 1

    different_provider = create_connection(
        client,
        provider="gemini",
        label="Main",
        model="gemini-3.8-flash",
    )
    assert different_provider["provider"] == "gemini"

    other_user = create_connection(client, user_id="user-2", label="Main")
    assert other_user["provider"] == "openai"
    assert other_user["label"] == "Main"

    second_openai = create_connection(client, label="Second")
    rename_conflict = client.patch(
        f"/api/connections/{second_openai['id']}",
        json={"label": "Main"},
        headers=headers(),
    )
    assert rename_conflict.status_code == 409
    unchanged = client.get(f"/api/connections/{second_openai['id']}", headers=headers())
    assert unchanged.json()["label"] == "Second"
    assert len(store.rows) == 4


def test_provider_specific_configuration_is_validated_and_saved(
    client: TestClient,
) -> None:
    cloudflare = create_connection(
        client,
        provider="cloudflare",
        label="Cloudflare",
        model="@cf/meta/llama-3.3-70b-instruct-fp8-fast",
        account_id="acct-123",
        api_key=_unit_key("cloudflare-abcd"),
    )
    assert cloudflare["provider"] == "cloudflare"
    assert cloudflare["account_id"] == "acct-123"
    assert cloudflare["base_url"] is None
    assert cloudflare["api_key_masked"] == "••••abcd"

    custom = create_connection(
        client,
        provider="custom",
        label="Local vLLM",
        model="local-model",
        base_url="http://localhost:9000/v1",
        api_key=_unit_key("custom-efgh"),
    )
    assert custom["provider"] == "custom"
    assert custom["base_url"] == "http://localhost:9000/v1"

    normalized = create_connection(
        client,
        provider=" OpenAI ",
        label="Normalized",
        api_key=_unit_key("normalized-ijkl"),
    )
    assert normalized["provider"] == "openai"


@pytest.mark.parametrize(
    ("overrides", "expected_message"),
    [
        ({"provider": "unknown-ai"}, "Unknown AI provider."),
        ({"provider": "cloudflare"}, "Cloudflare requires an Account ID."),
        ({"provider": "cloudflare", "account_id": "   "}, "Cloudflare requires an Account ID."),
        ({"provider": "custom"}, "A base URL is required for this provider."),
        ({"provider": "custom", "base_url": "ftp://example.com/v1"}, "valid http(s) URL"),
        ({"provider": "custom", "base_url": "not-a-url"}, "valid http(s) URL"),
    ],
)
def test_create_rejects_invalid_provider_configuration_without_echoing_key(
    client: TestClient,
    overrides: dict[str, Any],
    expected_message: str,
) -> None:
    response = client.post(
        "/api/connections",
        json=payload(**overrides),
        headers=headers(),
    )

    assert response.status_code == 422
    assert expected_message in response.json()["detail"]
    assert RAW_KEY not in response.text


@pytest.mark.parametrize(
    "bad_key",
    [
        "short",
        "   ",
        "sk-key with spaces 1234",
        "sk-bad-control\x07char",
        123456789012345,
        ["sk-list-secret-1234"],
    ],
)
def test_invalid_api_keys_are_never_echoed_in_validation_errors(
    client: TestClient,
    bad_key: object,
) -> None:
    response = client.post(
        "/api/connections",
        json=payload(api_key=bad_key),
        headers=headers(),
    )

    assert response.status_code == 422
    assert "Invalid API key." in response.text
    if isinstance(bad_key, str):
        if bad_key.strip():
            assert bad_key.strip() not in response.text
    else:
        assert str(bad_key) not in response.text


def test_validation_errors_do_not_echo_keys_for_unrelated_fields(
    client: TestClient,
) -> None:
    response = client.post(
        "/api/connections",
        json={"provider": "openai", "label": "x" * 500, "model": "gpt-5.4", "api_key": RAW_KEY},
        headers=headers(),
    )
    assert response.status_code == 422
    assert RAW_KEY not in response.text

    extra = client.post(
        "/api/connections",
        json={**payload(), "user_id": "someone-else"},
        headers=headers(),
    )
    assert extra.status_code == 422
    assert RAW_KEY not in extra.text

    missing_key = client.post(
        "/api/connections",
        json={"provider": "openai", "label": "No key", "model": "gpt-5.4"},
        headers=headers(),
    )
    assert missing_key.status_code == 422


def test_update_label_keeps_key_and_test_status(
    client: TestClient,
    store: FakeConnectionStore,
) -> None:
    created = create_connection(client)
    connection_id = created["id"]
    tested = client.post(f"/api/connections/{connection_id}/test", headers=headers())
    assert tested.status_code == 200
    assert tested.json()["ok"] is True
    before = clone_connection(store.rows[UUID(connection_id)])
    assert before.last_test_status == "ok"

    renamed = client.patch(
        f"/api/connections/{connection_id}",
        json={"label": "Renamed OpenAI"},
        headers=headers(),
    )
    assert renamed.status_code == 200
    data = renamed.json()
    assert data["label"] == "Renamed OpenAI"
    assert data["status"] == "ok"
    assert data["api_key_masked"] == "••••wxyz"
    assert data["last_tested_at"] is not None
    after = store.rows[UUID(connection_id)]
    assert after.encrypted_key == before.encrypted_key
    assert after.key_nonce == before.key_nonce

    model_changed = client.patch(
        f"/api/connections/{connection_id}",
        json={"model": "gpt-5.4"},
        headers=headers(),
    )
    assert model_changed.status_code == 200
    assert model_changed.json()["model"] == "gpt-5.4"
    assert model_changed.json()["status"] == "untested"
    assert model_changed.json()["last_tested_at"] is None
    assert model_changed.json()["last_test_error"] is None
    assert store.rows[UUID(connection_id)].encrypted_key == before.encrypted_key


def test_update_rejects_empty_null_invalid_and_immutable_fields(
    client: TestClient,
) -> None:
    created = create_connection(client)
    connection_id = created["id"]

    assert (
        client.patch(f"/api/connections/{connection_id}", json={}, headers=headers()).status_code
        == 422
    )
    for body in [
        {"label": None},
        {"model": None},
        {"api_key": None},
        {"label": "   "},
        {"model": "bad model with spaces"},
        {"api_key": "short"},
        {"provider": "anthropic"},
        {"status": "ok"},
    ]:
        response = client.patch(f"/api/connections/{connection_id}", json=body, headers=headers())
        assert response.status_code == 422, body
        assert RAW_KEY not in response.text

    unchanged = client.get(f"/api/connections/{connection_id}", headers=headers()).json()
    assert unchanged["label"] == "Personal OpenAI"
    assert unchanged["model"] == "gpt-5.4-mini"


def test_update_can_clear_optional_fields_unless_provider_requires_them(
    client: TestClient,
) -> None:
    custom = create_connection(
        client,
        provider="custom",
        label="Custom",
        base_url="http://localhost:9000/v1",
        model="local-model",
    )
    clearing_required = client.patch(
        f"/api/connections/{custom['id']}",
        json={"base_url": None},
        headers=headers(),
    )
    assert clearing_required.status_code == 422
    assert "base URL" in clearing_required.json()["detail"]

    cloudflare = create_connection(
        client,
        provider="cloudflare",
        label="Cloudflare",
        model="@cf/meta/llama-3.3-70b-instruct-fp8-fast",
        account_id="acct-123",
        api_key=_unit_key("cloudflare-2-abcd"),
    )
    clearing_account = client.patch(
        f"/api/connections/{cloudflare['id']}",
        json={"account_id": None},
        headers=headers(),
    )
    assert clearing_account.status_code == 422
    assert "Account ID" in clearing_account.json()["detail"]

    changed_account = client.patch(
        f"/api/connections/{cloudflare['id']}",
        json={"account_id": " acct-456 "},
        headers=headers(),
    )
    assert changed_account.status_code == 200
    assert changed_account.json()["account_id"] == "acct-456"


def test_rotating_api_key_reencrypts_and_uses_new_key(
    client: TestClient,
    store: FakeConnectionStore,
    factory: RecordingFactory,
) -> None:
    created = create_connection(client)
    connection_id = created["id"]
    before = clone_connection(store.rows[UUID(connection_id)])

    rotated = client.patch(
        f"/api/connections/{connection_id}",
        json={"api_key": NEW_KEY},
        headers=headers(),
    )

    assert rotated.status_code == 200
    data = rotated.json()
    assert data["api_key_masked"] == "••••9876"
    assert data["key_last4"] == "9876"
    assert data["status"] == "untested"
    assert NEW_KEY not in rotated.text
    after = store.rows[UUID(connection_id)]
    assert after.encrypted_key != before.encrypted_key
    assert after.key_nonce != before.key_nonce
    assert after.key_last4 == "9876"
    assert decrypt_row(store, connection_id) == NEW_KEY

    tested = client.post(f"/api/connections/{connection_id}/test", headers=headers())
    assert tested.status_code == 200
    assert tested.json()["ok"] is True
    assert [call.api_key for call in factory.calls] == [NEW_KEY]


def test_delete_connection_removes_it(
    client: TestClient,
    store: FakeConnectionStore,
) -> None:
    created = create_connection(client)
    connection_id = created["id"]

    deleted = client.delete(f"/api/connections/{connection_id}", headers=headers())
    assert deleted.status_code == 204
    assert deleted.content == b""
    assert store.rows == {}

    assert client.get(f"/api/connections/{connection_id}", headers=headers()).status_code == 404
    assert client.delete(f"/api/connections/{connection_id}", headers=headers()).status_code == 404
    assert client.get("/api/connections", headers=headers()).json() == []


def test_connection_test_success_records_status_and_uses_decrypted_key(
    client: TestClient,
    store: FakeConnectionStore,
    factory: RecordingFactory,
) -> None:
    created = create_connection(client)
    connection_id = created["id"]

    response = client.post(f"/api/connections/{connection_id}/test", headers=headers())

    assert response.status_code == 200
    data = response.json()
    assert data["ok"] is True
    assert data["status"] == "ok"
    assert data["provider"] == "openai"
    assert data["model"] == "gpt-5.4-mini"
    assert data["error_code"] is None
    assert data["message"] == "OpenAI connection works."
    assert data["latency_ms"] >= 0
    assert data["tested_at"]
    assert RAW_KEY not in response.text

    assert len(factory.calls) == 1
    call = factory.calls[0]
    assert call.provider_id == "openai"
    assert call.api_key == RAW_KEY
    assert call.model == "gpt-5.4-mini"
    assert call.account_id is None
    assert call.base_url is None
    assert call.session_id == connection_id
    assert call.timeout == CONNECTION_TEST_TIMEOUT_SECONDS

    assert len(factory.provider.requests) == 1
    provider_request = factory.provider.requests[0]
    assert provider_request.prompt.idea == "connection test"
    assert provider_request.model == "gpt-5.4-mini"
    assert provider_request.max_tokens == CONNECTION_TEST_MAX_TOKENS
    assert provider_request.max_tokens is not None and provider_request.max_tokens < 2500

    refreshed = client.get(f"/api/connections/{connection_id}", headers=headers()).json()
    assert refreshed["status"] == "ok"
    assert refreshed["last_tested_at"] is not None
    assert refreshed["last_test_error"] is None
    assert RAW_KEY.encode() not in store.rows[UUID(connection_id)].encrypted_key


def test_connection_test_failure_is_safe_and_can_recover(
    client: TestClient,
    store: FakeConnectionStore,
    factory: RecordingFactory,
) -> None:
    created = create_connection(client)
    connection_id = created["id"]
    factory.provider = StaticProvider(
        error=ProviderError(
            "OpenAI rejected the API key or permissions.",
            code="auth_error",
        )
    )

    failed = client.post(f"/api/connections/{connection_id}/test", headers=headers())

    assert failed.status_code == 200
    data = failed.json()
    assert data["ok"] is False
    assert data["status"] == "failed"
    assert data["error_code"] == "auth_error"
    assert data["message"] == "OpenAI rejected the API key or permissions."
    assert RAW_KEY not in failed.text

    stored = client.get(f"/api/connections/{connection_id}", headers=headers()).json()
    assert stored["status"] == "failed"
    assert stored["last_test_error"] == "OpenAI rejected the API key or permissions."
    assert stored["last_tested_at"] is not None
    assert RAW_KEY not in str(stored)
    assert RAW_KEY.encode() not in store.rows[UUID(connection_id)].encrypted_key

    factory.provider = StaticProvider()
    recovered = client.post(f"/api/connections/{connection_id}/test", headers=headers())
    assert recovered.status_code == 200
    assert recovered.json()["ok"] is True
    stored_again = client.get(f"/api/connections/{connection_id}", headers=headers()).json()
    assert stored_again["status"] == "ok"
    assert stored_again["last_test_error"] is None


def test_connection_test_handles_undecryptable_stored_key(
    client: TestClient,
    store: FakeConnectionStore,
    factory: RecordingFactory,
) -> None:
    created = create_connection(client)
    connection_id = created["id"]
    store.rows[UUID(connection_id)].encrypted_key = b"tampered-ciphertext"

    response = client.post(f"/api/connections/{connection_id}/test", headers=headers())

    assert response.status_code == 409
    assert "could not be decrypted" in response.json()["detail"]
    assert factory.calls == []


def test_provider_catalog_lists_presets_flags_and_model_suggestions(
    client: TestClient,
) -> None:
    response = client.get("/api/providers", headers=headers())

    assert response.status_code == 200
    presets = {item["id"]: item for item in response.json()}
    assert list(presets) == [
        "openai",
        "gemini",
        "anthropic",
        "openrouter",
        "opencode",
        "command_code",
        "cloudflare",
        "nvidia",
        "custom",
    ]
    expected_keys = {
        "id",
        "label",
        "family",
        "requires_account_id",
        "requires_base_url",
        "json_mode",
        "models",
    }
    for preset in presets.values():
        assert set(preset) == expected_keys
        assert isinstance(preset["models"], list)

    assert presets["openai"]["family"] == "openai_compat"
    assert presets["openai"]["json_mode"] is True
    assert "gpt-5.4-mini" in presets["openai"]["models"]
    assert presets["gemini"]["family"] == "gemini"
    assert presets["gemini"]["models"]
    assert presets["anthropic"]["family"] == "anthropic"
    assert presets["anthropic"]["models"]
    assert presets["command_code"]["family"] == "command_code"
    assert presets["command_code"]["json_mode"] is False
    assert presets["cloudflare"]["requires_account_id"] is True
    assert presets["cloudflare"]["json_mode"] is False
    assert presets["cloudflare"]["models"]
    assert presets["custom"]["requires_base_url"] is True
    assert presets["custom"]["json_mode"] is False
    assert presets["custom"]["models"] == []
