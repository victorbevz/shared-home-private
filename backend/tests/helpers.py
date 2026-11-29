from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import UUID

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

from app import auth
from app.auth import JwtVerifier

ISSUER = "https://supabase.example.test/auth/v1"
AUDIENCE = "authenticated"
DEFAULT_EMAIL = "test.user@example.test"


@pytest.fixture
def signing_key() -> rsa.RSAPrivateKey:
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


@pytest.fixture
def signed_verifier(
    monkeypatch: pytest.MonkeyPatch, signing_key: rsa.RSAPrivateKey
) -> rsa.RSAPrivateKey:
    fake_client = SimpleNamespace(
        get_signing_key_from_jwt=lambda _token: SimpleNamespace(
            key=signing_key.public_key()
        )
    )
    verifier = JwtVerifier(
        issuer=ISSUER,
        jwks_url=f"{ISSUER}/.well-known/jwks.json",
        audience=AUDIENCE,
        jwks_client=fake_client,
    )
    monkeypatch.setattr(auth, "verifier", verifier)
    return signing_key


def auth_headers(
    signing_key: rsa.RSAPrivateKey,
    user_id: UUID,
    email: str = DEFAULT_EMAIL,
) -> dict[str, str]:
    now = datetime.now(timezone.utc)
    token = jwt.encode(
        {
            "sub": str(user_id),
            "email": email,
            "iss": ISSUER,
            "aud": AUDIENCE,
            "iat": now,
            "exp": now + timedelta(hours=1),
        },
        signing_key,
        algorithm="RS256",
    )
    return {"Authorization": f"Bearer {token}"}
