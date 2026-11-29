from pathlib import Path

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_ENV_FILE = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=ROOT_ENV_FILE,
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = "postgresql+psycopg://shared_home:shared_home@localhost:5432/shared_home"

    # Serverless runtime uses the Transaction Pooler; migrations use a direct connection.
    migration_database_url: str = ""

    # Supabase Auth: populate from the real project during manual setup.
    supabase_url: str = ""
    supabase_jwks_url: str = ""
    supabase_audience: str = "authenticated"

    @model_validator(mode="after")
    def default_migration_url(self) -> "Settings":
        if not self.migration_database_url:
            self.migration_database_url = self.database_url
        return self


settings = Settings()
