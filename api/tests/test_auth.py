import base64
import time
from collections.abc import Iterator

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from fastapi.testclient import TestClient
from jwt import PyJWK

from app.auth import AuthenticationServiceUnavailable, JWKSProvider
from app.config import Settings
from app.main import create_app

AUTH_URL = "http://auth.test"
KID = "test-key-1"


def make_signing_key(kid: str = KID) -> tuple[Ed25519PrivateKey, dict[str, str], PyJWK]:
    private_key = Ed25519PrivateKey.generate()
    raw_public = private_key.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
    x = base64.urlsafe_b64encode(raw_public).rstrip(b"=").decode("ascii")
    jwk_dict = {
        "kty": "OKP",
        "crv": "Ed25519",
        "x": x,
        "kid": kid,
        "alg": "EdDSA",
        "use": "sig",
    }
    return private_key, jwk_dict, PyJWK.from_dict(jwk_dict, algorithm="EdDSA")


def make_token(
    private_key: Ed25519PrivateKey,
    *,
    sub: str | None = "user-123",
    issuer: str = AUTH_URL,
    audience: str = AUTH_URL,
    expires_in: int = 900,
    kid: str = KID,
) -> str:
    now = int(time.time())
    payload: dict[str, object] = {
        "iss": issuer,
        "aud": audience,
        "iat": now,
        "exp": now + expires_in,
        "email": "ada@example.com",
        "name": "Ada Lovelace",
        "image": "https://example.com/ada.png",
        "emailVerified": True,
    }
    if sub is not None:
        payload["sub"] = sub
    return jwt.encode(payload, private_key, algorithm="EdDSA", headers={"kid": kid})


class FakeJWKS:
    def __init__(self, keys: dict[str, PyJWK], *, unavailable: bool = False) -> None:
        self.keys = keys
        self.unavailable = unavailable
        self.calls: list[str] = []

    async def get_key(self, key_id: str) -> PyJWK | None:
        self.calls.append(key_id)
        if self.unavailable:
            raise AuthenticationServiceUnavailable
        return self.keys.get(key_id)


@pytest.fixture
def auth_app() -> Iterator[tuple[TestClient, FakeJWKS, Ed25519PrivateKey]]:
    private_key, _, public_key = make_signing_key()
    fake = FakeJWKS({KID: public_key})
    app = create_app(
        Settings(git_sha="test", better_auth_url=AUTH_URL),
        jwks_source=fake,
    )
    yield TestClient(app), fake, private_key


def test_me_returns_current_user_for_valid_token(
    auth_app: tuple[TestClient, FakeJWKS, Ed25519PrivateKey],
) -> None:
    client, fake, private_key = auth_app
    token = make_token(private_key)

    response = client.get("/api/me", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 200
    assert response.json() == {
        "id": "user-123",
        "email": "ada@example.com",
        "name": "Ada Lovelace",
        "email_verified": True,
        "image": "https://example.com/ada.png",
    }
    assert fake.calls == [KID]

    alias = client.get("/me", headers={"Authorization": f"Bearer {token}"})
    assert alias.status_code == 200
    assert alias.json()["id"] == "user-123"


def test_me_requires_bearer_token(auth_app: tuple[TestClient, FakeJWKS, Ed25519PrivateKey]) -> None:
    client, fake, _ = auth_app

    response = client.get("/api/me")

    assert response.status_code == 401
    assert response.json()["detail"] == "Not authenticated"
    assert response.headers["www-authenticate"] == "Bearer"
    assert fake.calls == []


@pytest.mark.parametrize(
    "header",
    [
        "Bearer",
        "Basic abc",
        "Bearer not-a-jwt",
        "Bearer a.b.c",
    ],
)
def test_me_rejects_malformed_authorization_header(
    auth_app: tuple[TestClient, FakeJWKS, Ed25519PrivateKey],
    header: str,
) -> None:
    client, _, _ = auth_app

    response = client.get("/api/me", headers={"Authorization": header})

    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"


def test_me_rejects_expired_token(auth_app: tuple[TestClient, FakeJWKS, Ed25519PrivateKey]) -> None:
    client, _, private_key = auth_app
    token = make_token(private_key, expires_in=-30)

    response = client.get("/api/me", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 401
    assert response.json()["detail"] == "Token expired"


def test_me_rejects_wrong_issuer(auth_app: tuple[TestClient, FakeJWKS, Ed25519PrivateKey]) -> None:
    client, _, private_key = auth_app
    token = make_token(private_key, issuer="http://evil.example")

    response = client.get("/api/me", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 401
    assert response.json()["detail"] == "Invalid token"


def test_me_rejects_wrong_audience(
    auth_app: tuple[TestClient, FakeJWKS, Ed25519PrivateKey],
) -> None:
    client, _, private_key = auth_app
    token = make_token(private_key, audience="http://other-app.example")

    response = client.get("/api/me", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 401


def test_me_rejects_missing_subject(
    auth_app: tuple[TestClient, FakeJWKS, Ed25519PrivateKey],
) -> None:
    client, _, private_key = auth_app
    token = make_token(private_key, sub=None)

    response = client.get("/api/me", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 401


def test_me_rejects_unknown_key_id(
    auth_app: tuple[TestClient, FakeJWKS, Ed25519PrivateKey],
) -> None:
    client, fake, private_key = auth_app
    token = make_token(private_key, kid="rotated-away")

    response = client.get("/api/me", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 401
    assert fake.calls == ["rotated-away"]


def test_me_rejects_non_eddsa_algorithm(
    auth_app: tuple[TestClient, FakeJWKS, Ed25519PrivateKey],
) -> None:
    client, fake, _ = auth_app
    now = int(time.time())
    token = jwt.encode(
        {"sub": "user-123", "iss": AUTH_URL, "aud": AUTH_URL, "iat": now, "exp": now + 60},
        "test-only-hs256-secret-that-is-at-least-32-bytes",
        algorithm="HS256",
        headers={"kid": KID},
    )

    response = client.get("/api/me", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 401
    assert fake.calls == []


def test_me_returns_503_when_jwks_is_unavailable() -> None:
    fake = FakeJWKS({}, unavailable=True)
    app = create_app(Settings(git_sha="test", better_auth_url=AUTH_URL), jwks_source=fake)
    token = make_token(make_signing_key()[0])

    response = TestClient(app).get("/api/me", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 503
    assert response.json()["detail"] == "Authentication service unavailable"
    assert response.headers["retry-after"] == "5"


@pytest.mark.asyncio
async def test_jwks_provider_caches_keys_and_refreshes_on_unknown_kid() -> None:
    _, jwk_dict, _ = make_signing_key()
    requests: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(str(request.url))
        return httpx.Response(200, json={"keys": [jwk_dict]})

    provider = JWKSProvider(
        "https://auth.example/api/auth/jwks",
        transport=httpx.MockTransport(handler),
        refresh_cooldown_seconds=0,
    )

    first = await provider.get_key(KID)
    second = await provider.get_key(KID)
    missing = await provider.get_key("unknown-kid")

    assert first is not None
    assert first.key_id == KID
    assert second is not None
    assert missing is None
    assert len(requests) == 2
    assert requests[0] == "https://auth.example/api/auth/jwks"


@pytest.mark.asyncio
async def test_jwks_provider_raises_when_endpoint_fails() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, json={"error": "down"})

    provider = JWKSProvider(
        "https://auth.example/api/auth/jwks",
        transport=httpx.MockTransport(handler),
    )

    with pytest.raises(AuthenticationServiceUnavailable):
        await provider.get_key(KID)
