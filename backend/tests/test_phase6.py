from datetime import date, datetime, timedelta, timezone
from typing import Any
from uuid import UUID, uuid4

from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import Profile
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
    title: str = "Groceries",
) -> dict[str, Any]:
    response = client.post(
        f"/api/v1/homes/{home_id}/expenses",
        json={"title": title, "amount_minor": amount, "spent_on": str(date.today())},
        headers={**_headers(key, user), "Idempotency-Key": str(uuid4())},
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_expense_reversal_preserves_history_and_updates_balances(
    client: TestClient,
    db_session: Session,
    signed_verifier: rsa.RSAPrivateKey,
) -> None:
    owner, member, other, outsider = uuid4(), uuid4(), uuid4(), uuid4()
    home = _home(client, signed_verifier, owner)
    _join(client, signed_verifier, db_session, owner, home["id"], member, "Mira")
    _join(client, signed_verifier, db_session, owner, home["id"], other, "Jan")
    home_id = home["id"]
    expense = _expense(client, signed_verifier, member, home_id, 1000)
    path = f"/api/v1/homes/{home_id}/expenses/{expense['id']}/reversal"

    before = client.get(
        f"/api/v1/homes/{home_id}/balances", headers=_headers(signed_verifier, owner)
    ).json()
    assert before["total_expenses_minor"] == 1000

    key = str(uuid4())
    payload = {"reason": "entered twice"}
    response = client.post(
        path,
        json=payload,
        headers={**_headers(signed_verifier, owner), "Idempotency-Key": key},
    )
    assert response.status_code == 201, response.text
    assert response.json()["expense_id"] == expense["id"]
    replay = client.post(
        path,
        json=payload,
        headers={**_headers(signed_verifier, owner), "Idempotency-Key": key},
    )
    assert replay.status_code == 201
    assert replay.json()["id"] == response.json()["id"]

    assert client.post(
        path,
        json=payload,
        headers={**_headers(signed_verifier, owner), "Idempotency-Key": str(uuid4())},
    ).status_code == 409
    assert client.post(
        path,
        json=payload,
        headers={**_headers(signed_verifier, other), "Idempotency-Key": str(uuid4())},
    ).status_code == 403
    assert client.post(
        path,
        json=payload,
        headers={**_headers(signed_verifier, outsider), "Idempotency-Key": str(uuid4())},
    ).status_code == 404

    after = client.get(
        f"/api/v1/homes/{home_id}/balances", headers=_headers(signed_verifier, owner)
    ).json()
    assert after["total_expenses_minor"] == 0
    assert all(item["net_minor"] == 0 for item in after["items"])
    listed = client.get(
        f"/api/v1/homes/{home_id}/expenses", headers=_headers(signed_verifier, owner)
    ).json()["items"]
    assert len(listed) == 1 and listed[0]["reversed"] is True
    assert client.patch(
        f"/api/v1/homes/{home_id}/expenses/{expense['id']}",
        json={"title": "Changed"},
        headers=_headers(signed_verifier, owner),
    ).status_code == 409
    assert client.delete(
        f"/api/v1/homes/{home_id}/expenses/{expense['id']}",
        headers=_headers(signed_verifier, owner),
    ).status_code == 409


def test_bill_charge_is_idempotent_and_advances_due_date(
    client: TestClient,
    db_session: Session,
    signed_verifier: rsa.RSAPrivateKey,
) -> None:
    owner, member, outsider = uuid4(), uuid4(), uuid4()
    home = _home(client, signed_verifier, owner)
    _join(client, signed_verifier, db_session, owner, home["id"], member, "Mira")
    home_id = home["id"]
    due = date.today()

    created = client.post(
        f"/api/v1/homes/{home_id}/bills",
        json={
            "title": "Internet",
            "amount_minor": 1200,
            "cadence_days": 30,
            "next_due_date": str(due),
        },
        headers=_headers(signed_verifier, owner),
    )
    assert created.status_code == 201, created.text
    bill = created.json()
    assert bill["next_due_date"] == str(due)

    assert client.post(
        f"/api/v1/homes/{home_id}/bills",
        json={
            "title": "Bad",
            "amount_minor": 0,
            "cadence_days": 30,
            "next_due_date": str(due),
        },
        headers=_headers(signed_verifier, owner),
    ).status_code == 422

    charge_path = f"/api/v1/homes/{home_id}/bills/{bill['id']}/charge"
    key = str(uuid4())
    first = client.post(
        charge_path, headers={**_headers(signed_verifier, member), "Idempotency-Key": key}
    )
    assert first.status_code == 201, first.text
    replay = client.post(
        charge_path, headers={**_headers(signed_verifier, member), "Idempotency-Key": key}
    )
    assert replay.status_code == 201
    assert replay.json()["expense_id"] == first.json()["expense_id"]

    second = client.post(
        charge_path,
        headers={**_headers(signed_verifier, member), "Idempotency-Key": str(uuid4())},
    )
    assert second.status_code == 201, second.text
    assert second.json()["expense_id"] != first.json()["expense_id"]
    assert second.json()["next_due_date"] == str(due + timedelta(days=30))
    assert client.post(
        charge_path,
        headers={**_headers(signed_verifier, outsider), "Idempotency-Key": str(uuid4())},
    ).status_code == 404

    expenses = client.get(
        f"/api/v1/homes/{home_id}/expenses", headers=_headers(signed_verifier, owner)
    ).json()["items"]
    assert len(expenses) == 2
    assert {item["bill_id"] for item in expenses} == {bill["id"]}
    assert client.get(
        f"/api/v1/homes/{home_id}/bills", headers=_headers(signed_verifier, owner)
    ).json()["items"][0]["next_due_date"] == str(due + timedelta(days=60))


def test_calendar_inventory_and_rotation_workflows(
    client: TestClient,
    db_session: Session,
    signed_verifier: rsa.RSAPrivateKey,
) -> None:
    owner, member, outsider = uuid4(), uuid4(), uuid4()
    home = _home(client, signed_verifier, owner)
    _join(client, signed_verifier, db_session, owner, home["id"], member, "Mira")
    home_id = home["id"]
    starts = datetime.now(timezone.utc) + timedelta(days=1)
    ends = starts + timedelta(hours=2)

    event = client.post(
        f"/api/v1/homes/{home_id}/calendar",
        json={
            "title": "Plumber",
            "description": "Morning visit",
            "starts_at": starts.isoformat(),
            "ends_at": ends.isoformat(),
        },
        headers=_headers(signed_verifier, member),
    )
    assert event.status_code == 201, event.text
    event_id = event.json()["id"]
    assert client.patch(
        f"/api/v1/homes/{home_id}/calendar/{event_id}",
        json={"archived": True},
        headers=_headers(signed_verifier, member),
    ).status_code == 403
    assert client.patch(
        f"/api/v1/homes/{home_id}/calendar/{event_id}",
        json={"archived": True},
        headers=_headers(signed_verifier, owner),
    ).status_code == 200
    assert client.get(
        f"/api/v1/homes/{home_id}/calendar", headers=_headers(signed_verifier, outsider)
    ).status_code == 404

    item = client.post(
        f"/api/v1/homes/{home_id}/inventory",
        json={"name": "Dish soap", "quantity": "2 bottles"},
        headers=_headers(signed_verifier, owner),
    )
    assert item.status_code == 201, item.text
    item_id = item.json()["id"]
    added = client.post(
        f"/api/v1/homes/{home_id}/inventory/{item_id}/add-to-shopping",
        headers=_headers(signed_verifier, member),
    )
    assert added.status_code == 200, added.text
    assert added.json()["added_to_shopping_at"] is not None
    shopping = client.get(
        f"/api/v1/homes/{home_id}/shopping", headers=_headers(signed_verifier, owner)
    ).json()["items"]
    assert any(entry["name"] == "Dish soap" and entry["quantity"] == "2 bottles" for entry in shopping)

    duty = client.post(
        f"/api/v1/homes/{home_id}/rotations",
        json={"title": "Dishes", "member_ids": [str(member), str(owner)]},
        headers=_headers(signed_verifier, owner),
    )
    assert duty.status_code == 201, duty.text
    duty_id = duty.json()["id"]
    assert duty.json()["current_user_id"] == str(member)
    advanced = client.post(
        f"/api/v1/homes/{home_id}/rotations/{duty_id}/advance",
        headers=_headers(signed_verifier, member),
    )
    assert advanced.status_code == 200, advanced.text
    assert advanced.json()["current_user_id"] == str(owner)
    assert len(advanced.json()["entries"]) == 2
    assert client.post(
        f"/api/v1/homes/{home_id}/rotations/{duty_id}/advance",
        headers=_headers(signed_verifier, outsider),
    ).status_code == 404
