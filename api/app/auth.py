import asyncio
import time
from typing import Annotated, Protocol

import httpx
import jwt
from fastapi import Depends, Header, HTTPException, Request, status
from jwt import PyJWK
from pydantic import BaseModel

ALLOWED_ALGORITHMS = ("EdDSA",)
_BEARER_HEADER = {"WWW-Authenticate": "Bearer"}


class AuthenticationServiceUnavailable(Exception):
    """Raised when the Better Auth JWKS endpoint cannot provide usable keys."""


class JWKSource(Protocol):
    async def get_key(self, key_id: str) -> PyJWK | None: ...


class CurrentUser(BaseModel):
    id: str
    email: str | None = None
    name: str | None = None
    email_verified: bool | None = None
    image: str | None = None


class JWKSProvider:
    """Fetch, cache and refresh Better Auth public keys for JWT verification."""

    def __init__(
        self,
        jwks_url: str,
        *,
        cache_ttl_seconds: float = 300.0,
        timeout_seconds: float = 5.0,
        refresh_cooldown_seconds: float = 5.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._jwks_url = jwks_url
        self._cache_ttl_seconds = cache_ttl_seconds
        self._timeout_seconds = timeout_seconds
        self._refresh_cooldown_seconds = refresh_cooldown_seconds
        self._transport = transport
        self._keys: dict[str, PyJWK] = {}
        self._expires_at = 0.0
        self._last_refresh_attempt = 0.0
        self._lock = asyncio.Lock()

    async def get_key(self, key_id: str) -> PyJWK | None:
        now = time.monotonic()
        if now < self._expires_at and key_id in self._keys:
            return self._keys[key_id]
        async with self._lock:
            now = time.monotonic()
            if now < self._expires_at and key_id in self._keys:
                return self._keys[key_id]
            if (
                self._keys
                and self._refresh_cooldown_seconds > 0
                and now - self._last_refresh_attempt < self._refresh_cooldown_seconds
            ):
                return self._keys.get(key_id)
            await self._refresh()
            return self._keys.get(key_id)

    async def _refresh(self) -> None:
        self._last_refresh_attempt = time.monotonic()
        try:
            async with httpx.AsyncClient(
                timeout=self._timeout_seconds,
                transport=self._transport,
            ) as client:
                response = await client.get(self._jwks_url)
                response.raise_for_status()
                payload = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise AuthenticationServiceUnavailable from exc

        raw_keys = payload.get("keys") if isinstance(payload, dict) else None
        if not isinstance(raw_keys, list) or not raw_keys:
            raise AuthenticationServiceUnavailable

        keys: dict[str, PyJWK] = {}
        for raw in raw_keys:
            if not isinstance(raw, dict):
                continue
            key_id = raw.get("kid")
            if not isinstance(key_id, str) or not key_id:
                continue
            try:
                keys[key_id] = PyJWK.from_dict(raw, algorithm="EdDSA")
            except jwt.PyJWTError:
                continue
        if not keys:
            raise AuthenticationServiceUnavailable
        self._keys = keys
        self._expires_at = time.monotonic() + self._cache_ttl_seconds


def get_jwks_source(request: Request) -> JWKSource:
    source: JWKSource = request.app.state.jwks_source
    return source


def _unauthorized(detail: str = "Not authenticated") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers=_BEARER_HEADER,
    )


def _string_or_none(value: object) -> str | None:
    return value if isinstance(value, str) else None


async def get_current_user(
    request: Request,
    jwks_source: Annotated[JWKSource, Depends(get_jwks_source)],
    authorization: Annotated[str | None, Header()] = None,
) -> CurrentUser:
    """Verify a Better Auth JWT (EdDSA + issuer + audience + expiry) and map its claims."""

    if not authorization:
        raise _unauthorized()
    scheme, _, raw_token = authorization.partition(" ")
    token = raw_token.strip()
    if scheme.lower() != "bearer" or not token:
        raise _unauthorized()

    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError:
        raise _unauthorized("Invalid token") from None
    if header.get("alg") not in ALLOWED_ALGORITHMS:
        raise _unauthorized("Invalid token")
    key_id = header.get("kid")
    if not isinstance(key_id, str) or not key_id:
        raise _unauthorized("Invalid token")

    try:
        jwk = await jwks_source.get_key(key_id)
    except AuthenticationServiceUnavailable:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication service unavailable",
            headers={"Retry-After": "5"},
        ) from None
    if jwk is None:
        raise _unauthorized("Invalid token")

    settings = request.app.state.settings
    issuer = settings.better_auth_url.rstrip("/")
    try:
        payload = jwt.decode(
            token,
            jwk.key,
            algorithms=list(ALLOWED_ALGORITHMS),
            issuer=issuer,
            audience=issuer,
            options={"require": ["exp", "iat", "sub"]},
        )
    except jwt.ExpiredSignatureError:
        raise _unauthorized("Token expired") from None
    except jwt.PyJWTError:
        raise _unauthorized("Invalid token") from None

    subject = payload.get("sub")
    if not isinstance(subject, str) or not subject:
        raise _unauthorized("Invalid token")
    verified = payload.get("emailVerified", payload.get("email_verified"))
    return CurrentUser(
        id=subject,
        email=_string_or_none(payload.get("email")),
        name=_string_or_none(payload.get("name")),
        email_verified=verified if isinstance(verified, bool) else None,
        image=_string_or_none(payload.get("image")),
    )
