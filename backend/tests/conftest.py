from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session, sessionmaker

from app.config import settings
from app.db import get_db
from app.main import app

TEST_DATABASE_URL = f"{settings.database_url.rsplit('/', 1)[0]}/shared_home_test"
test_engine = create_engine(TEST_DATABASE_URL, pool_pre_ping=True)
TestSession = sessionmaker(bind=test_engine, autoflush=False, expire_on_commit=False)


@pytest.fixture(autouse=True)
def clean_tables() -> Iterator[None]:
    with test_engine.begin() as connection:
        connection.execute(
            text(
                "truncate table rotation_entries, rotation_duties, inventory_items, "
                "calendar_events, expense_reversals, idempotency_records, settlements, "
                "expense_shares, expenses, bills, tasks, shopping_items, invites, "
                "memberships, homes, profiles restart identity cascade"
            )
        )
    yield


@pytest.fixture
def db_session() -> Iterator[Session]:
    with TestSession() as session:
        yield session


@pytest.fixture
def client(db_session: Session) -> Iterator[TestClient]:
    def override_get_db() -> Iterator[Session]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as test_client:
            yield test_client
    finally:
        app.dependency_overrides.clear()
