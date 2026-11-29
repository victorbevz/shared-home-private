from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_ENV_FILE = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=ROOT_ENV_FILE,
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = "postgresql+psycopg://shared_home:shared_home@localhost:5432/shared_home"

    # Supabase Auth: populate from the real project during manual setup.
    supabase_url: str = ""
    supabase_jwks_url: str = ""
    supabase_audience: str = "authenticated"


settings = Settings()
