from datetime import date, datetime, timedelta, timezone
from typing import Any
from uuid import UUID, uuid4

from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api import expenses as expenses_api
from app.models import ExpenseShare, Membership, Profile
from helpers import auth_headers, signing_key, signed_verifier


def _headers(key: rsa.RSAPrivateKey, user_id: UUID) -> dict[str, str]:
    return auth_headers(key, user_id)


def _home(client: TestClient, key: rsa.RSAPrivateKey, owner: UUID) -> dict[str, Any]:
    response = client.post(
        "/api/v1/homes", json={"name": "Flat"}, headers=_headers(key, owner)
    )
    assert response.status_code == 201, response.text
    return response.json()


def _join(
    client: TestClient,
    key: rsa.RSAPrivateKey,
    db_session: Session,
    owner: UUID,
    home_id: str,
    member: UUID,
    name: str,
) -> None:
    invite = client.post(
        f"/api/v1/homes/{home_id}/invites", json={}, headers=_headers(key, owner)
    )
    assert invite.status_code == 201, invite.text
    db_session.add(Profile(id=member, display_name=name))
    db_session.flush()
    accepted = client.post(
        "/api/v1/invites/accept",
        json={"token": invite.json()["token"]},
        headers=_headers(key, member),
    )
    assert accepted.status_code == 200, accepted.text


def _expense(
    client: TestClient,
    key: rsa.RSAPrivateKey,
    user: UUID,
    home_id: str,
    amount: int,
    payer_id: UUID | None = None,
) -> dict[str, Any]:
    response = client.post(
        f"/api/v1/homes/{home_id}/expenses",
        json={
            "title": "Groceries",
            "amount_minor": amount,
            "spent_on": str(date.today()),
            "payer_id": str(payer_id) if payer_id else None,
        },
        headers={**_headers(key, user), "Idempotency-Key": str(uuid4())},
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_updating_expense_preserves_historical_participants_and_inactive_payer(
    client: TestClient,
    db_session: Session,
    signed_verifier: rsa.RSAPrivateKey,
) -> None:
    owner, member = uuid4(), uuid4()
    home = _home(client, signed_verifier, owner)
    _join(client, signed_verifier, db_session, owner, home["id"], member, "Mira")
    home_id = home["id"]
    expense = _expense(client, signed_verifier, owner, home_id, 1000, payer_id=member)

    membership = db_session.execute(
        select(Membership).where(
            Membership.home_id == UUID(home_id), Membership.user_id == member
        )
    ).scalar_one()
    membership.is_active = False
    db_session.commit()

    updated = client.patch(
        f"/api/v1/homes/{home_id}/expenses/{expense['id']}",
        json={"amount_minor": 2000},
        headers=_headers(signed_verifier, owner),
    )
    assert updated.status_code == 200, updated.text
    shares = updated.json()["shares"]
    assert {share["user_id"] for share in shares} == {str(owner), str(member)}
    assert {share["amount_minor"] for share in shares} == {1000, 1000}
    assert updated.json()["payer_id"] == str(member)


def test_bill_charge_idempotency_key_is_scoped_to_bill(
    client: TestClient,
    signed_verifier: rsa.RSAPrivateKey,
) -> None:
    owner = uuid4()
    home = _home(client, signed_verifier, owner)
    home_id = home["id"]
    bills = []
    for title in ("Internet", "Electricity"):
        created = client.post(
            f"/api/v1/homes/{home_id}/bills",
            json={
                "title": title,
                "amount_minor": 1200,
                "cadence_days": 30,
                "next_due_date": str(date.today()),
            },
            headers=_headers(signed_verifier, owner),
        )
        assert created.status_code == 201, created.text
        bills.append(created.json())

    key = str(uuid4())
    first = client.post(
        f"/api/v1/homes/{home_id}/bills/{bills[0]['id']}/charge",
        headers={**_headers(signed_verifier, owner), "Idempotency-Key": key},
    )
    assert first.status_code == 201, first.text
    assert first.json()["id"] == first.json()["expense_id"]

    collision = client.post(
        f"/api/v1/homes/{home_id}/bills/{bills[1]['id']}/charge",
        headers={**_headers(signed_verifier, owner), "Idempotency-Key": key},
    )
    assert collision.status_code == 409, collision.text
    expenses = client.get(
        f"/api/v1/homes/{home_id}/expenses", headers=_headers(signed_verifier, owner)
    ).json()["items"]
    assert len(expenses) == 1
    assert expenses[0]["bill_id"] == bills[0]["id"]


def test_invalid_list_cursors_return_validation_error(
    client: TestClient,
    signed_verifier: rsa.RSAPrivateKey,
) -> None:
    owner = uuid4()
    home = _home(client, signed_verifier, owner)
    home_id = home["id"]
    for path in (
        "expenses",
        "settlements",
        "shopping",
        "tasks",
    ):
        response = client.get(
            f"/api/v1/homes/{home_id}/{path}?cursor=not-a-uuid",
            headers=_headers(signed_verifier, owner),
        )
        assert response.status_code == 422, (path, response.text)


def test_expansion_blank_text_and_duplicate_rotation_members_are_rejected(
    client: TestClient,
    signed_verifier: rsa.RSAPrivateKey,
) -> None:
    owner = uuid4()
    home = _home(client, signed_verifier, owner)
    home_id = home["id"]
    headers = _headers(signed_verifier, owner)

    bill = client.post(
        f"/api/v1/homes/{home_id}/bills",
        json={
            "title": "   ",
            "amount_minor": 100,
            "cadence_days": 30,
            "next_due_date": str(date.today()),
        },
        headers=headers,
    )
    assert bill.status_code == 422, bill.text

    starts = datetime.now(timezone.utc) + timedelta(days=1)
    event = client.post(
        f"/api/v1/homes/{home_id}/calendar",
        json={
            "title": " ",
            "starts_at": starts.isoformat(),
            "ends_at": (starts + timedelta(hours=1)).isoformat(),
        },
        headers=headers,
    )
    assert event.status_code == 422, event.text

    inventory = client.post(
        f"/api/v1/homes/{home_id}/inventory", json={"name": "  "}, headers=headers
    )
    assert inventory.status_code == 422, inventory.text

    rotation = client.post(
        f"/api/v1/homes/{home_id}/rotations",
        json={"title": "Bins", "member_ids": [str(owner), str(owner)]},
        headers=headers,
    )
    assert rotation.status_code == 422, rotation.text


def test_expansion_pagination_stops_on_exact_page(
    client: TestClient,
    signed_verifier: rsa.RSAPrivateKey,
) -> None:
    owner = uuid4()
    home = _home(client, signed_verifier, owner)
    home_id = home["id"]
    headers = _headers(signed_verifier, owner)

    for title in ("Internet", "Electricity"):
        assert client.post(
            f"/api/v1/homes/{home_id}/bills",
            json={
                "title": title,
                "amount_minor": 100,
                "cadence_days": 30,
                "next_due_date": str(date.today()),
            },
            headers=headers,
        ).status_code == 201
    bills = client.get(
        f"/api/v1/homes/{home_id}/bills?limit=2", headers=headers
    ).json()
    assert len(bills["items"]) == 2
    assert bills["next_cursor"] is None

    starts = datetime.now(timezone.utc) + timedelta(days=1)
    for title in ("One", "Two"):
        assert client.post(
            f"/api/v1/homes/{home_id}/calendar",
            json={
                "title": title,
                "starts_at": starts.isoformat(),
                "ends_at": (starts + timedelta(hours=1)).isoformat(),
            },
            headers=headers,
        ).status_code == 201
    events = client.get(
        f"/api/v1/homes/{home_id}/calendar?limit=2", headers=headers
    ).json()
    assert len(events["items"]) == 2
    assert events["next_cursor"] is None


def test_expense_writes_lock_home(
    client: TestClient,
    db_session: Session,
    signed_verifier: rsa.RSAPrivateKey,
    monkeypatch: Any,
) -> None:
    owner = uuid4()
    home = _home(client, signed_verifier, owner)
    home_id = home["id"]
    calls = []
    original = expenses_api.lock_home

    def tracking_lock(db: Session, locked_home_id: UUID) -> None:
        calls.append(locked_home_id)
        original(db, locked_home_id)

    monkeypatch.setattr(expenses_api, "lock_home", tracking_lock)
    expense = _expense(client, signed_verifier, owner, home_id, 1000)
    reversal = client.post(
        f"/api/v1/homes/{home_id}/expenses/{expense['id']}/reversal",
        json={"reason": "duplicate"},
        headers={**_headers(signed_verifier, owner), "Idempotency-Key": str(uuid4())},
    )
    assert reversal.status_code == 201, reversal.text
    assert calls == [UUID(home_id), UUID(home_id)]
