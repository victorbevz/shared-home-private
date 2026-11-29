from dataclasses import dataclass
from typing import Annotated, Any
from uuid import UUID

import jwt
from fastapi import Depends, Header, HTTPException, status

from app.config import settings


class InvalidTokenError(Exception):
    pass


@dataclass(frozen=True)
class CurrentUser:
    id: UUID
    email: str | None


class JwtVerifier:
    def __init__(
        self,
        *,
        issuer: str,
        jwks_url: str,
        audience: str,
        jwks_client: Any | None = None,
    ) -> None:
        self.issuer = issuer
        self.audience = audience
        self.client = jwks_client or jwt.PyJWKClient(
            jwks_url, cache_jwk_set=True, lifespan=300
        )

    def verify(self, token: str) -> CurrentUser:
        try:
            signing_key = self.client.get_signing_key_from_jwt(token)
            claims = jwt.decode(
                token,
                signing_key.key,
                algorithms=["RS256", "ES256"],
                audience=self.audience,
                issuer=self.issuer,
                options={"require": ["exp", "sub", "aud", "iss"]},
            )
            return CurrentUser(
                id=UUID(str(claims["sub"])), email=claims.get("email")
            )
        except (jwt.PyJWTError, ValueError, TypeError, AttributeError) as exc:
            raise InvalidTokenError from exc


def _default_verifier() -> JwtVerifier:
    base_url = settings.supabase_url.rstrip("/")
    return JwtVerifier(
        issuer=f"{base_url}/auth/v1",
        jwks_url=settings.supabase_jwks_url
        or f"{base_url}/auth/v1/.well-known/jwks.json",
        audience=settings.supabase_audience,
    )


verifier: JwtVerifier | None = (
    _default_verifier() if settings.supabase_url else None
)


def get_current_user(
    authorization: Annotated[str | None, Header()] = None,
) -> CurrentUser:
    if verifier is None or not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
            headers={"Cache-Control": "no-store"},
        )
    try:
        return verifier.verify(authorization.removeprefix("Bearer ").strip())
    except InvalidTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token.",
            headers={"Cache-Control": "no-store"},
        ) from None


CurrentUserDep = Annotated[CurrentUser, Depends(get_current_user)]
