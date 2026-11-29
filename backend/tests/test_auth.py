from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import UUID, uuid4

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec, rsa

from app.auth import InvalidTokenError, JwtVerifier

ISSUER = "https://example.supabase.co/auth/v1"
AUDIENCE = "authenticated"
JWKS_URL = f"{ISSUER}/.well-known/jwks.json"


class FakeJwksClient:
    def __init__(self, public_key: rsa.RSAPublicKey | ec.EllipticCurvePublicKey) -> None:
        self.public_key = public_key

    def get_signing_key_from_jwt(self, _token: str) -> SimpleNamespace:
        return SimpleNamespace(key=self.public_key)


@pytest.fixture
def private_key() -> rsa.RSAPrivateKey:
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


@pytest.fixture
def verifier(private_key: rsa.RSAPrivateKey) -> JwtVerifier:
    return JwtVerifier(
        issuer=ISSUER,
        jwks_url=JWKS_URL,
        audience=AUDIENCE,
        jwks_client=FakeJwksClient(private_key.public_key()),
    )


def make_token(private_key: rsa.RSAPrivateKey, **overrides: object) -> str:
    now = datetime.now(timezone.utc)
    claims: dict[str, object] = {
        "sub": str(uuid4()),
        "email": "user@example.com",
        "iss": ISSUER,
        "aud": AUDIENCE,
        "iat": now,
        "exp": now + timedelta(minutes=10),
    }
    claims.update(overrides)
    return jwt.encode(claims, private_key, algorithm="RS256", headers={"kid": "test-key"})


def test_verifier_accepts_valid_token(
    verifier: JwtVerifier, private_key: rsa.RSAPrivateKey
) -> None:
    token = make_token(private_key)
    subject = jwt.decode(
        token,
        private_key.public_key(),
        algorithms=["RS256"],
        audience=AUDIENCE,
        issuer=ISSUER,
    )["sub"]

    user = verifier.verify(token)

    assert user.id == UUID(subject)
    assert user.email == "user@example.com"


def test_verifier_accepts_supabase_es256_token() -> None:
    private_key = ec.generate_private_key(ec.SECP256R1())
    verifier = JwtVerifier(
        issuer=ISSUER,
        jwks_url=JWKS_URL,
        audience=AUDIENCE,
        jwks_client=FakeJwksClient(private_key.public_key()),
    )
    token = jwt.encode(
        {
            "sub": str(uuid4()),
            "email": "user@example.com",
            "iss": ISSUER,
            "aud": AUDIENCE,
            "iat": datetime.now(timezone.utc),
            "exp": datetime.now(timezone.utc) + timedelta(minutes=10),
        },
        private_key,
        algorithm="ES256",
        headers={"kid": "test-key"},
    )

    user = verifier.verify(token)

    assert user.email == "user@example.com"
    with pytest.raises(InvalidTokenError):
        verifier.verify(
            jwt.encode(
                {
                    "sub": str(uuid4()),
                    "email": "user@example.com",
                    "iss": ISSUER,
                    "aud": AUDIENCE,
                    "iat": datetime.now(timezone.utc),
                    "exp": datetime.now(timezone.utc) + timedelta(minutes=10),
                },
                ec.generate_private_key(ec.SECP256R1()),
                algorithm="ES256",
                headers={"kid": "test-key"},
            )
        )


def test_verifier_rejects_wrong_signature(verifier: JwtVerifier) -> None:
    other_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)

    with pytest.raises(InvalidTokenError):
        verifier.verify(make_token(other_key))


@pytest.mark.parametrize(
    "overrides",
    [
        {"iss": "https://evil.example/auth/v1"},
        {"aud": "other-audience"},
        {"exp": datetime.now(timezone.utc) - timedelta(minutes=1)},
        {"sub": "not-a-uuid"},
    ],
)
def test_verifier_rejects_invalid_claims(
    verifier: JwtVerifier,
    private_key: rsa.RSAPrivateKey,
    overrides: dict[str, object],
) -> None:
    with pytest.raises(InvalidTokenError):
        verifier.verify(make_token(private_key, **overrides))
