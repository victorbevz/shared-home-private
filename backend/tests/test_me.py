from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from app import auth
from app.auth import CurrentUser, JwtVerifier
from app.main import app

client = TestClient(app)
ISSUER = "https://example.supabase.co/auth/v1"
AUDIENCE = "authenticated"


def configure_verifier(monkeypatch: pytest.MonkeyPatch) -> rsa.RSAPrivateKey:
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    fake_client = SimpleNamespace(
        get_signing_key_from_jwt=lambda _token: SimpleNamespace(
            key=private_key.public_key()
        )
    )
    verifier = JwtVerifier(
        issuer=ISSUER,
        jwks_url=f"{ISSUER}/.well-known/jwks.json",
        audience=AUDIENCE,
        jwks_client=fake_client,
    )
    monkeypatch.setattr(auth, "verifier", verifier)
    return private_key


def make_token(private_key: rsa.RSAPrivateKey, subject: str) -> str:
    now = datetime.now(timezone.utc)
    return jwt.encode(
        {
            "sub": subject,
            "email": "user@example.com",
            "iss": ISSUER,
            "aud": AUDIENCE,
            "iat": now,
            "exp": now + timedelta(minutes=10),
        },
        private_key,
        algorithm="RS256",
        headers={"kid": "test-key"},
    )


def test_me_requires_authentication() -> None:
    response = client.get("/api/v1/me")

    assert response.status_code == 401
    assert response.json() == {
        "error": {
            "code": "unauthorized",
            "message": "Authentication required.",
            "fields": {},
        }
    }


def test_me_returns_identity_for_valid_token(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    private_key = configure_verifier(monkeypatch)
    subject = str(uuid4())

    response = client.get(
        "/api/v1/me",
        headers={"Authorization": f"Bearer {make_token(private_key, subject)}"},
    )

    assert response.status_code == 200
    assert response.json() == {"id": subject, "email": "user@example.com"}
    assert response.headers["cache-control"] == "no-store"


def test_me_rejects_malformed_token(monkeypatch: pytest.MonkeyPatch) -> None:
    configure_verifier(monkeypatch)

    response = client.get(
        "/api/v1/me", headers={"Authorization": "Bearer not-a-jwt"}
    )

    assert response.status_code == 401
    assert response.json()["error"]["message"] == "Invalid or expired token."
