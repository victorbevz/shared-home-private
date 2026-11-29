from datetime import date, timedelta
from typing import Any
from uuid import UUID, uuid4

from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import Profile, ShoppingItem, Task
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
) -> None:
    response = client.post(
        f"/api/v1/homes/{home_id}/expenses",
        json={"title": "Groceries", "amount_minor": amount, "spent_on": str(date.today())},
        headers={**_headers(key, user), "Idempotency-Key": str(uuid4())},
    )
    assert response.status_code == 201, response.text


def _settle(
    client: TestClient,
    key: rsa.RSAPrivateKey,
    sender: UUID,
    recipient: UUID,
    home_id: str,
    amount: int,
) -> None:
    response = client.post(
        f"/api/v1/homes/{home_id}/settlements",
        json={"recipient_id": str(recipient), "amount_minor": amount},
        headers={**_headers(key, sender), "Idempotency-Key": str(uuid4())},
    )
    assert response.status_code == 201, response.text


def test_dashboard_reports_money_counts_and_activity(
    client: TestClient,
    db_session: Session,
    signed_verifier: rsa.RSAPrivateKey,
) -> None:
    owner, member = uuid4(), uuid4()
    home = _home(client, signed_verifier, owner)
    _join(client, signed_verifier, db_session, owner, home["id"], member, "Mira")
    home_id = home["id"]

    _expense(client, signed_verifier, owner, home_id, 1000)
    _settle(client, signed_verifier, member, owner, home_id, 500)
    assert client.post(
        f"/api/v1/homes/{home_id}/shopping",
        json={"name": "Milk", "quantity": "2"},
        headers=_headers(signed_verifier, member),
    ).status_code == 201
    assert client.post(
        f"/api/v1/homes/{home_id}/shopping",
        json={"name": "Bread"},
        headers=_headers(signed_verifier, owner),
    ).status_code == 201
    items = client.get(
        f"/api/v1/homes/{home_id}/shopping", headers=_headers(signed_verifier, owner)
    ).json()["items"]
    assert client.patch(
        f"/api/v1/homes/{home_id}/shopping/{items[0]['id']}",
        json={"purchased": True},
        headers=_headers(signed_verifier, member),
    ).status_code == 200
    due = str(date.today() + timedelta(days=2))
    assert client.post(
        f"/api/v1/homes/{home_id}/tasks",
        json={"title": "Take out bins", "assignee_id": str(member), "due_date": due},
        headers=_headers(signed_verifier, owner),
    ).status_code == 201

    summary = client.get(
        f"/api/v1/homes/{home_id}/dashboard", headers=_headers(signed_verifier, owner)
    )
    assert summary.status_code == 200, summary.text
    data = summary.json()
    assert data["balance_minor"] == 0
    assert data["total_expenses_minor"] == 1000
    assert data["total_settlements_minor"] == 500
    assert data["settlement_count"] == 1
    assert data["last_settlement_at"] is not None
    assert data["member_count"] == 2
    assert len(data["balances"]) == 2
    assert {item["net_minor"] for item in data["balances"]} == {0}
    assert data["open_shopping_count"] == 1
    assert data["purchased_shopping_count"] == 1
    assert data["task_total_count"] == 1
    assert data["completed_task_count"] == 0
    assert data["open_task_count"] == 1
    assert data["upcoming_task_count"] == 1
    assert data["overdue_task_count"] == 0
    kinds = {activity["kind"] for activity in data["recent_activity"]}
    assert {"expense", "settlement", "shopping", "task"} <= kinds


def test_dashboard_is_home_scoped_and_private(
    client: TestClient,
    db_session: Session,
    signed_verifier: rsa.RSAPrivateKey,
) -> None:
    owner, member, outsider = uuid4(), uuid4(), uuid4()
    first = _home(client, signed_verifier, owner)
    second = _home(client, signed_verifier, member)
    _expense(client, signed_verifier, owner, first["id"], 500)
    client.post(
        f"/api/v1/homes/{second['id']}/shopping",
        json={"name": "Other home"},
        headers=_headers(signed_verifier, member),
    )
    path = f"/api/v1/homes/{first['id']}/dashboard"

    assert client.get(path).status_code == 401
    assert client.get(path, headers=_headers(signed_verifier, outsider)).status_code == 404
    response = client.get(path, headers=_headers(signed_verifier, owner))
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["total_expenses_minor"] == 500
    assert data["open_shopping_count"] == 0
    assert all(item["name"] != "Other home" for item in data["shopping_items"])


def test_shopping_and_task_lists_reach_every_record(
    client: TestClient,
    db_session: Session,
    signed_verifier: rsa.RSAPrivateKey,
) -> None:
    owner, other = uuid4(), uuid4()
    home = _home(client, signed_verifier, owner)
    foreign = _home(client, signed_verifier, other)
    for index in range(22):
        db_session.add(
            ShoppingItem(
                id=uuid4(),
                home_id=UUID(home["id"]),
                name=f"Item {index}",
                created_by=owner,
            )
        )
        db_session.add(
            Task(
                id=uuid4(),
                home_id=UUID(home["id"]),
                title=f"Task {index}",
                created_by=owner,
            )
        )
    db_session.add(
        ShoppingItem(
            id=uuid4(),
            home_id=UUID(foreign["id"]),
            name="Foreign item",
            created_by=other,
        )
    )
    db_session.commit()

    first = client.get(
        f"/api/v1/homes/{home['id']}/shopping", headers=_headers(signed_verifier, owner)
    )
    assert first.status_code == 200, first.text
    assert len(first.json()["items"]) == 20
    cursor = first.json()["next_cursor"]
    assert cursor
    second = client.get(
        f"/api/v1/homes/{home['id']}/shopping?cursor={cursor}",
        headers=_headers(signed_verifier, owner),
    )
    assert second.status_code == 200, second.text
    assert len(second.json()["items"]) == 2
    assert second.json()["next_cursor"] is None

    first_tasks = client.get(
        f"/api/v1/homes/{home['id']}/tasks?status=all",
        headers=_headers(signed_verifier, owner),
    )
    assert len(first_tasks.json()["items"]) == 20
    cursor = first_tasks.json()["next_cursor"]
    second_tasks = client.get(
        f"/api/v1/homes/{home['id']}/tasks?status=all&cursor={cursor}",
        headers=_headers(signed_verifier, owner),
    )
    assert len(second_tasks.json()["items"]) == 2
    assert second_tasks.json()["next_cursor"] is None


def test_two_member_workflow_and_protected_access(
    client: TestClient,
    db_session: Session,
    signed_verifier: rsa.RSAPrivateKey,
) -> None:
    owner, member, outsider = uuid4(), uuid4(), uuid4()
    key = signed_verifier

    profile = client.get("/api/v1/me", headers=_headers(key, owner))
    assert profile.status_code == 200, profile.text
    renamed = client.patch(
        "/api/v1/profile",
        json={"display_name": "Viktor"},
        headers=_headers(key, owner),
    )
    assert renamed.status_code == 200 and renamed.json()["display_name"] == "Viktor"

    home = _home(client, key, owner)
    assert client.get(f"/api/v1/homes/{home['id']}").status_code == 401
    _join(client, key, db_session, owner, home["id"], member, "Mira")
    members = client.get(
        f"/api/v1/homes/{home['id']}/members", headers=_headers(key, owner)
    )
    assert members.status_code == 200 and len(members.json()["items"]) == 2

    _expense(client, key, member, home["id"], 900)
    balances = client.get(
        f"/api/v1/homes/{home['id']}/balances", headers=_headers(key, owner)
    ).json()
    debtor = next(item for item in balances["items"] if item["net_minor"] < 0)
    creditor = next(item for item in balances["items"] if item["net_minor"] > 0)
    _settle(client, key, UUID(debtor["user_id"]), UUID(creditor["user_id"]), home["id"], 450)

    item = client.post(
        f"/api/v1/homes/{home['id']}/shopping",
        json={"name": "Rice"},
        headers=_headers(key, member),
    ).json()
    assert client.patch(
        f"/api/v1/homes/{home['id']}/shopping/{item['id']}",
        json={"purchased": True},
        headers=_headers(key, owner),
    ).status_code == 200
    task = client.post(
        f"/api/v1/homes/{home['id']}/tasks",
        json={"title": "Water plants", "assignee_id": str(member)},
        headers=_headers(key, owner),
    ).json()
    assert client.patch(
        f"/api/v1/homes/{home['id']}/tasks/{task['id']}",
        json={"completed": True},
        headers=_headers(key, member),
    ).status_code == 200

    summary = client.get(
        f"/api/v1/homes/{home['id']}/dashboard", headers=_headers(key, member)
    )
    assert summary.status_code == 200, summary.text
    assert summary.json()["total_expenses_minor"] == 900
    assert summary.json()["total_settlements_minor"] == 450
    assert summary.json()["completed_task_count"] == 1
    assert summary.json()["purchased_shopping_count"] == 1

    other_home = _home(client, key, outsider)
    assert client.get(
        f"/api/v1/homes/{home['id']}/expenses", headers=_headers(key, outsider)
    ).status_code == 404
    assert client.get(
        f"/api/v1/homes/{home['id']}/tasks", headers=_headers(key, outsider)
    ).status_code == 404
    assert client.get(
        f"/api/v1/homes/{home['id']}/dashboard", headers=_headers(key, outsider)
    ).status_code == 404
    assert client.get(
        f"/api/v1/homes/{other_home['id']}/dashboard", headers=_headers(key, owner)
    ).status_code == 404
