from datetime import date
from typing import Any
from uuid import UUID, uuid4

from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Expense, ExpenseShare, Membership, Profile, Settlement
from helpers import auth_headers, signing_key, signed_verifier


def _headers(key: rsa.RSAPrivateKey, user_id: UUID) -> dict[str, str]:
    return auth_headers(key, user_id)


def _create_home(client: TestClient, key: rsa.RSAPrivateKey, owner_id: UUID) -> dict[str, Any]:
    response = client.post(
        "/api/v1/homes", json={"name": "Flat"}, headers=_headers(key, owner_id)
    )
    assert response.status_code == 201, response.text
    return response.json()


def _add_member(
    client: TestClient,
    key: rsa.RSAPrivateKey,
    db_session: Session,
    owner_id: UUID,
    home_id: str,
    user_id: UUID,
    name: str,
) -> None:
    db_session.add(Profile(id=user_id, display_name=name))
    db_session.flush()
    db_session.add(
        Membership(
            id=uuid4(),
            home_id=UUID(home_id),
            user_id=user_id,
            role="member",
            is_active=True,
        )
    )
    db_session.commit()
    assert (
        client.get(
            f"/api/v1/homes/{home_id}", headers=_headers(key, user_id)
        ).status_code
        == 200
    )


def _create_expense(
    client: TestClient,
    key: rsa.RSAPrivateKey,
    user_id: UUID,
    home_id: str,
    amount_minor: int,
    payer_id: UUID | None = None,
    idem_key: str | None = None,
) -> Any:
    return client.post(
        f"/api/v1/homes/{home_id}/expenses",
        json={
            "title": "Groceries",
            "description": "Weekly shop",
            "category": "food",
            "amount_minor": amount_minor,
            "payer_id": str(payer_id or user_id),
            "spent_on": "2026-11-23",
        },
        headers={**_headers(key, user_id), "Idempotency-Key": idem_key or str(uuid4())},
    )


def _net(balances: dict[str, Any], user_id: UUID) -> int:
    for item in balances["items"]:
        if item["user_id"] == str(user_id):
            return item["net_minor"]
    raise AssertionError(f"No balance for {user_id}")


def test_expense_access_requires_active_membership(
    client: TestClient, signed_verifier: rsa.RSAPrivateKey
) -> None:
    owner_id, outsider_id = uuid4(), uuid4()
    home = _create_home(client, signed_verifier, owner_id)
    path = f"/api/v1/homes/{home['id']}/expenses"

    assert client.get(path).status_code == 401
    assert client.get(path, headers=_headers(signed_verifier, outsider_id)).status_code == 404


def test_equal_split_rounding_and_history(
    client: TestClient,
    signed_verifier: rsa.RSAPrivateKey,
    db_session: Session,
) -> None:
    owner_id, member_a, member_b = uuid4(), uuid4(), uuid4()
    home = _create_home(client, signed_verifier, owner_id)
    home_id = home["id"]
    for user_id in (member_a, member_b):
        _add_member(client, signed_verifier, db_session, owner_id, home_id, user_id, "Member")

    created = _create_expense(client, signed_verifier, owner_id, home_id, 1000)
    assert created.status_code == 201, created.text
    expense = created.json()
    assert expense["amount_minor"] == 1000
    assert expense["currency"] == "PLN"
    assert expense["description"] == "Weekly shop"
    shares = expense["shares"]
    assert sorted(share["amount_minor"] for share in shares) == [333, 333, 334]
    assert sum(share["amount_minor"] for share in shares) == 1000
    assert {share["user_id"] for share in shares} == {
        str(owner_id),
        str(member_a),
        str(member_b),
    }

    detail = client.get(
        f"/api/v1/homes/{home_id}/expenses/{expense['id']}",
        headers=_headers(signed_verifier, member_a),
    )
    assert detail.status_code == 200
    assert detail.json()["id"] == expense["id"]

    listed = client.get(
        f"/api/v1/homes/{home_id}/expenses?limit=1",
        headers=_headers(signed_verifier, member_b),
    )
    assert listed.status_code == 200
    assert len(listed.json()["items"]) == 1


def test_expense_edit_delete_and_cross_home_isolation(
    client: TestClient,
    signed_verifier: rsa.RSAPrivateKey,
    db_session: Session,
) -> None:
    owner_id, member_id, other_owner = uuid4(), uuid4(), uuid4()
    home = _create_home(client, signed_verifier, owner_id)
    other_home = _create_home(client, signed_verifier, other_owner)
    home_id = home["id"]
    _add_member(client, signed_verifier, db_session, owner_id, home_id, member_id, "Member")

    expense = _create_expense(client, signed_verifier, owner_id, home_id, 500).json()
    path = f"/api/v1/homes/{home_id}/expenses/{expense['id']}"

    assert (
        client.patch(
            path,
            json={"title": "Changed", "amount_minor": 2000},
            headers=_headers(signed_verifier, member_id),
        ).status_code
        == 403
    )
    updated = client.patch(
        path,
        json={"title": "Changed", "amount_minor": 2000},
        headers=_headers(signed_verifier, owner_id),
    )
    assert updated.status_code == 200
    assert updated.json()["amount_minor"] == 2000
    assert sum(share["amount_minor"] for share in updated.json()["shares"]) == 2000

    cross = f"/api/v1/homes/{other_home['id']}/expenses/{expense['id']}"
    assert client.get(cross, headers=_headers(signed_verifier, other_owner)).status_code == 404
    assert (
        client.delete(cross, headers=_headers(signed_verifier, other_owner)).status_code
        == 404
    )

    assert client.delete(path, headers=_headers(signed_verifier, owner_id)).status_code == 204
    listed = client.get(
        f"/api/v1/homes/{home_id}/expenses", headers=_headers(signed_verifier, owner_id)
    )
    assert listed.json()["items"] == []
    assert db_session.execute(select(Expense)).scalar_one_or_none() is None
    assert db_session.execute(select(ExpenseShare)).scalar_one_or_none() is None


def test_expense_validation_and_idempotency(
    client: TestClient, signed_verifier: rsa.RSAPrivateKey
) -> None:
    owner_id = uuid4()
    home_id = _create_home(client, signed_verifier, owner_id)["id"]
    headers = _headers(signed_verifier, owner_id)

    assert (
        client.post(
            f"/api/v1/homes/{home_id}/expenses",
            json={"title": "Bad", "amount_minor": 0, "spent_on": "2026-11-23"},
            headers={**headers, "Idempotency-Key": str(uuid4())},
        ).status_code
        == 422
    )
    assert (
        client.post(
            f"/api/v1/homes/{home_id}/expenses",
            json={"title": "Bad", "amount_minor": 100, "spent_on": "2026-11-23"},
            headers=headers,
        ).status_code
        == 422
    )
    bad_payer = client.post(
        f"/api/v1/homes/{home_id}/expenses",
        json={
            "title": "Bad payer",
            "amount_minor": 100,
            "payer_id": str(uuid4()),
            "spent_on": "2026-11-23",
        },
        headers={**headers, "Idempotency-Key": str(uuid4())},
    )
    assert bad_payer.status_code == 422

    key = str(uuid4())
    first = _create_expense(client, signed_verifier, owner_id, home_id, 300, idem_key=key)
    second = _create_expense(client, signed_verifier, owner_id, home_id, 300, idem_key=key)
    assert first.status_code == second.status_code == 201
    assert first.json()["id"] == second.json()["id"]
    conflict = _create_expense(client, signed_verifier, owner_id, home_id, 400, idem_key=key)
    assert conflict.status_code == 409
    listed = client.get(
        f"/api/v1/homes/{home_id}/expenses", headers=headers
    )
    assert len(listed.json()["items"]) == 1


def test_balances_include_inactive_members_and_sum_to_zero(
    client: TestClient,
    signed_verifier: rsa.RSAPrivateKey,
    db_session: Session,
) -> None:
    owner_id, member_id = uuid4(), uuid4()
    home_id = _create_home(client, signed_verifier, owner_id)["id"]
    _add_member(client, signed_verifier, db_session, owner_id, home_id, member_id, "Member")

    assert _create_expense(client, signed_verifier, owner_id, home_id, 900).status_code == 201
    removed = client.delete(
        f"/api/v1/homes/{home_id}/members/{member_id}",
        headers=_headers(signed_verifier, owner_id),
    )
    assert removed.status_code == 204

    response = client.get(
        f"/api/v1/homes/{home_id}/balances", headers=_headers(signed_verifier, owner_id)
    )
    assert response.status_code == 200
    balances = response.json()
    assert balances["total_expenses_minor"] == 900
    assert _net(balances, owner_id) == 450
    assert _net(balances, member_id) == -450
    assert sum(item["net_minor"] for item in balances["items"]) == 0
    assert all(item["is_active"] for item in balances["items"] if item["user_id"] == str(owner_id))
    assert any(
        item["user_id"] == str(member_id) and item["is_active"] is False
        for item in balances["items"]
    )
    assert balances["suggestions"] == [
        {
            "from_user_id": str(member_id),
            "to_user_id": str(owner_id),
            "amount_minor": 450,
        }
    ]


def test_settlement_updates_balances_and_rejects_invalid_payments(
    client: TestClient,
    signed_verifier: rsa.RSAPrivateKey,
    db_session: Session,
) -> None:
    owner_id, debtor_id, third_id = uuid4(), uuid4(), uuid4()
    home_id = _create_home(client, signed_verifier, owner_id)["id"]
    for user_id in (debtor_id, third_id):
        _add_member(client, signed_verifier, db_session, owner_id, home_id, user_id, "Member")

    created = _create_expense(client, signed_verifier, owner_id, home_id, 1000)
    assert created.status_code == 201, created.text
    shares = {share["user_id"]: share["amount_minor"] for share in created.json()["shares"]}
    path = f"/api/v1/homes/{home_id}/settlements"
    debtor_headers = {
        **_headers(signed_verifier, debtor_id),
        "Idempotency-Key": str(uuid4()),
    }
    paid = client.post(
        path,
        json={"recipient_id": str(owner_id), "amount_minor": 100, "sender_id": str(third_id)},
        headers=debtor_headers,
    )
    assert paid.status_code == 201, paid.text
    settlement = paid.json()
    assert settlement["sender_id"] == str(debtor_id)
    assert settlement["amount_minor"] == 100

    balances = client.get(
        f"/api/v1/homes/{home_id}/balances", headers=debtor_headers
    ).json()
    assert _net(balances, debtor_id) == -shares[str(debtor_id)] + 100
    assert _net(balances, owner_id) == 1000 - shares[str(owner_id)] - 100
    assert sum(item["net_minor"] for item in balances["items"]) == 0

    def attempt(recipient: UUID, amount: int) -> Any:
        return client.post(
            path,
            json={"recipient_id": str(recipient), "amount_minor": amount},
            headers={**debtor_headers, "Idempotency-Key": str(uuid4())},
        )

    assert attempt(debtor_id, 10).status_code == 422
    assert attempt(third_id, 10).status_code == 422
    assert attempt(owner_id, 9999).status_code == 422
    assert attempt(uuid4(), 10).status_code == 422

    history = client.get(path, headers=debtor_headers)
    assert history.status_code == 200
    assert [item["id"] for item in history.json()["items"]] == [settlement["id"]]


def test_settlement_retry_is_idempotent_and_deletion_restores_balances(
    client: TestClient,
    signed_verifier: rsa.RSAPrivateKey,
    db_session: Session,
) -> None:
    owner_id, debtor_id = uuid4(), uuid4()
    home_id = _create_home(client, signed_verifier, owner_id)["id"]
    _add_member(client, signed_verifier, db_session, owner_id, home_id, debtor_id, "Member")
    assert _create_expense(client, signed_verifier, owner_id, home_id, 1000).status_code == 201

    path = f"/api/v1/homes/{home_id}/settlements"
    key = str(uuid4())
    body = {"recipient_id": str(owner_id), "amount_minor": 200}
    first = client.post(
        path, json=body, headers={**_headers(signed_verifier, debtor_id), "Idempotency-Key": key}
    )
    second = client.post(
        path, json=body, headers={**_headers(signed_verifier, debtor_id), "Idempotency-Key": key}
    )
    assert first.status_code == second.status_code == 201
    settlement_id = first.json()["id"]
    assert second.json()["id"] == settlement_id

    conflict = client.post(
        path,
        json={**body, "amount_minor": 300},
        headers={**_headers(signed_verifier, debtor_id), "Idempotency-Key": key},
    )
    assert conflict.status_code == 409
    assert db_session.execute(select(Settlement)).scalars().all().__len__() == 1

    deleted = client.delete(
        f"{path}/{settlement_id}", headers=_headers(signed_verifier, owner_id)
    )
    assert deleted.status_code == 204
    balances = client.get(
        f"/api/v1/homes/{home_id}/balances", headers=_headers(signed_verifier, owner_id)
    ).json()
    assert _net(balances, debtor_id) == -500
    assert sum(item["net_minor"] for item in balances["items"]) == 0


def test_member_cannot_leave_with_outstanding_balance(
    client: TestClient,
    signed_verifier: rsa.RSAPrivateKey,
    db_session: Session,
) -> None:
    owner_id, debtor_id = uuid4(), uuid4()
    home_id = _create_home(client, signed_verifier, owner_id)["id"]
    _add_member(client, signed_verifier, db_session, owner_id, home_id, debtor_id, "Member")
    assert _create_expense(client, signed_verifier, owner_id, home_id, 100).status_code == 201

    leave_path = f"/api/v1/homes/{home_id}/leave"
    blocked = client.post(leave_path, headers=_headers(signed_verifier, debtor_id))
    assert blocked.status_code == 409

    settled = client.post(
        f"/api/v1/homes/{home_id}/settlements",
        json={"recipient_id": str(owner_id), "amount_minor": 50},
        headers={**_headers(signed_verifier, debtor_id), "Idempotency-Key": str(uuid4())},
    )
    assert settled.status_code == 201, settled.text
    left = client.post(leave_path, headers=_headers(signed_verifier, debtor_id))
    assert left.status_code == 204
