from types import SimpleNamespace

import pytest


def test_create_app_engine_configures_serverless_database_pool(monkeypatch):
    from app import db

    captured: dict[str, object] = {}
    sentinel = object()

    def fake_create_engine(url: str, **kwargs: object) -> object:
        captured["url"] = url
        captured.update(kwargs)
        return sentinel

    monkeypatch.setattr(db, "create_engine", fake_create_engine)
    url = "postgresql+psycopg://user:example:6543/postgres?sslmode=require"

    assert db.create_app_engine(url) is sentinel
    assert captured["url"] == url
    assert captured["pool_pre_ping"] is True
    assert captured["pool_size"] == 1
    assert captured["max_overflow"] == 0
    assert captured["connect_args"] == {"prepare_threshold": None}


def test_settings_read_separate_migration_database_url(monkeypatch):
    from app.config import Settings

    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg://runtime")
    monkeypatch.setenv("MIGRATION_DATABASE_URL", "postgresql+psycopg://migration")

    settings = Settings(_env_file=None)

    assert settings.database_url == "postgresql+psycopg://runtime"
    assert settings.migration_database_url == "postgresql+psycopg://migration"


def test_settings_fall_back_to_runtime_database_url_for_migrations(monkeypatch):
    from app.config import Settings

    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg://runtime")
    monkeypatch.delenv("MIGRATION_DATABASE_URL", raising=False)

    assert Settings(_env_file=None).migration_database_url == "postgresql+psycopg://runtime"


def test_migration_guard_rejects_supabase_managed_table():
    from app.migration_safety import reject_protected_tables

    directives = [
        SimpleNamespace(
            ops=[
                SimpleNamespace(
                    schema="auth",
                    table_name="users",
                    op_name="drop_table",
                )
            ]
        )
    ]

    with pytest.raises(RuntimeError, match="auth.users"):
        reject_protected_tables(None, None, directives)


def test_migration_guard_allows_application_table():
    from app.migration_safety import reject_protected_tables

    directives = [
        SimpleNamespace(
            ops=[
                SimpleNamespace(
                    schema=None,
                    table_name="homes",
                    op_name="drop_table",
                )
            ]
        )
    ]

    reject_protected_tables(None, None, directives)
