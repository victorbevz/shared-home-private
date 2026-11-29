from datetime import date, timedelta
from typing import Any
from uuid import UUID, uuid4

from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import Membership, Profile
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
        client.get(f"/api/v1/homes/{home_id}", headers=_headers(key, user_id)).status_code
        == 200
    )


def _add_item(
    client: TestClient, key: rsa.RSAPrivateKey, user_id: UUID, home_id: str, name: str
) -> dict[str, Any]:
    response = client.post(
        f"/api/v1/homes/{home_id}/shopping",
        json={"name": name, "quantity": "2"},
        headers=_headers(key, user_id),
    )
    assert response.status_code == 201, response.text
    return response.json()


def _add_task(
    client: TestClient,
    key: rsa.RSAPrivateKey,
    user_id: UUID,
    home_id: str,
    title: str,
    assignee_id: UUID | None = None,
    due_on: date | None = None,
) -> dict[str, Any]:
    response = client.post(
        f"/api/v1/homes/{home_id}/tasks",
        json={
            "title": title,
            "assignee_id": str(assignee_id) if assignee_id else None,
            "due_date": due_on.isoformat() if due_on else None,
        },
        headers=_headers(key, user_id),
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_shopping_requires_active_membership_and_home_isolation(
    client: TestClient, signed_verifier: rsa.RSAPrivateKey
) -> None:
    owner_id, outsider_id = uuid4(), uuid4()
    home = _create_home(client, signed_verifier, owner_id)
    other_home = _create_home(client, signed_verifier, outsider_id)
    path = f"/api/v1/homes/{home['id']}/shopping"

    assert client.get(path, headers=_headers(signed_verifier, owner_id)).status_code == 200
    assert client.get(path, headers=_headers(signed_verifier, outsider_id)).status_code == 404
    assert (
        client.post(path, json={"name": "Milk"}, headers=_headers(signed_verifier, outsider_id)).status_code
        == 404
    )
    assert (
        client.get(
            f"/api/v1/homes/{other_home['id']}/shopping",
            headers=_headers(signed_verifier, owner_id),
        ).status_code
        == 404
    )


def test_shopping_member_can_add_and_toggle_purchased_idempotently(
    client: TestClient,
    signed_verifier: rsa.RSAPrivateKey,
    db_session: Session,
) -> None:
    owner_id, member_id = uuid4(), uuid4()
    home = _create_home(client, signed_verifier, owner_id)
    _add_member(client, signed_verifier, db_session, home["id"], member_id, "Member")
    item = _add_item(client, signed_verifier, member_id, home["id"], "Milk")
    assert item["created_by"] == str(member_id)
    assert item["purchased"] is False

    path = f"/api/v1/homes/{home['id']}/shopping/{item['id']}"
    first = client.patch(
        path, json={"purchased": True}, headers=_headers(signed_verifier, member_id)
    )
    assert first.status_code == 200, first.text
    assert first.json()["purchased"] is True
    repeat = client.patch(
        path, json={"purchased": True}, headers=_headers(signed_verifier, member_id)
    )
    assert repeat.status_code == 200
    assert repeat.json()["purchased"] is True
    reopened = client.patch(
        path, json={"purchased": False}, headers=_headers(signed_verifier, member_id)
    )
    assert reopened.json()["purchased"] is False


def test_shopping_edit_and_delete_require_author_or_owner(
    client: TestClient,
    signed_verifier: rsa.RSAPrivateKey,
    db_session: Session,
) -> None:
    owner_id, author_id, other_id = uuid4(), uuid4(), uuid4()
    home = _create_home(client, signed_verifier, owner_id)
    _add_member(client, signed_verifier, db_session, home["id"], author_id, "Author")
    _add_member(client, signed_verifier, db_session, home["id"], other_id, "Other")
    item = _add_item(client, signed_verifier, author_id, home["id"], "Tea")
    path = f"/api/v1/homes/{home['id']}/shopping/{item['id']}"

    denied = client.patch(
        path, json={"name": "Coffee"}, headers=_headers(signed_verifier, other_id)
    )
    assert denied.status_code == 403
    allowed = client.patch(
        path, json={"quantity": "3"}, headers=_headers(signed_verifier, owner_id)
    )
    assert allowed.status_code == 200
    assert allowed.json()["quantity"] == "3"
    assert client.delete(path, headers=_headers(signed_verifier, other_id)).status_code == 403
    assert client.delete(path, headers=_headers(signed_verifier, author_id)).status_code == 204


def test_shopping_archive_requires_author_or_owner_and_hides_by_default(
    client: TestClient,
    signed_verifier: rsa.RSAPrivateKey,
    db_session: Session,
) -> None:
    owner_id, member_id = uuid4(), uuid4()
    home = _create_home(client, signed_verifier, owner_id)
    _add_member(client, signed_verifier, db_session, home["id"], member_id, "Member")
    item = _add_item(client, signed_verifier, member_id, home["id"], "Soap")
    path = f"/api/v1/homes/{home['id']}/shopping/{item['id']}"

    denied = client.patch(
        path, json={"archived": True}, headers=_headers(signed_verifier, owner_id)
    )
    assert denied.status_code == 200
    listing = client.get(
        f"/api/v1/homes/{home['id']}/shopping", headers=_headers(signed_verifier, owner_id)
    ).json()
    assert listing["items"] == []
    with_archived = client.get(
        f"/api/v1/homes/{home['id']}/shopping?include_archived=true",
        headers=_headers(signed_verifier, owner_id),
    ).json()
    assert len(with_archived["items"]) == 1

    second = _add_item(client, signed_verifier, owner_id, home["id"], "Towels")
    forbidden = client.patch(
        f"/api/v1/homes/{home['id']}/shopping/{second['id']}",
        json={"archived": True},
        headers=_headers(signed_verifier, member_id),
    )
    assert forbidden.status_code == 403


def test_tasks_require_active_membership_and_valid_assignee(
    client: TestClient, signed_verifier: rsa.RSAPrivateKey, db_session: Session
) -> None:
    owner_id, member_id, outsider_id = uuid4(), uuid4(), uuid4()
    home = _create_home(client, signed_verifier, owner_id)
    _add_member(client, signed_verifier, db_session, home["id"], member_id, "Member")
    path = f"/api/v1/homes/{home['id']}/tasks"

    assert client.get(path, headers=_headers(signed_verifier, outsider_id)).status_code == 404
    bad = client.post(
        path,
        json={"title": "Clean", "assignee_id": str(outsider_id)},
        headers=_headers(signed_verifier, owner_id),
    )
    assert bad.status_code == 422
    task = _add_task(client, signed_verifier, owner_id, home["id"], "Clean", member_id)
    assert task["assignee_id"] == str(member_id)


def test_task_completion_allowed_for_author_assignee_owner_only(
    client: TestClient,
    signed_verifier: rsa.RSAPrivateKey,
    db_session: Session,
) -> None:
    owner_id, assignee_id, other_id = uuid4(), uuid4(), uuid4()
    home = _create_home(client, signed_verifier, owner_id)
    _add_member(client, signed_verifier, db_session, home["id"], assignee_id, "Assignee")
    _add_member(client, signed_verifier, db_session, home["id"], other_id, "Other")
    task = _add_task(client, signed_verifier, owner_id, home["id"], "Vacuum", assignee_id)
    path = f"/api/v1/homes/{home['id']}/tasks/{task['id']}"

    denied = client.patch(
        path, json={"completed": True}, headers=_headers(signed_verifier, other_id)
    )
    assert denied.status_code == 403
    done = client.patch(
        path, json={"completed": True}, headers=_headers(signed_verifier, assignee_id)
    )
    assert done.status_code == 200
    assert done.json()["completed"] is True
    repeat = client.patch(
        path, json={"completed": True}, headers=_headers(signed_verifier, assignee_id)
    )
    assert repeat.json()["completed_at"] == done.json()["completed_at"]
    reopened = client.patch(
        path, json={"completed": False}, headers=_headers(signed_verifier, owner_id)
    )
    assert reopened.json()["completed"] is False


def test_task_edit_delete_and_archive_require_author_or_owner(
    client: TestClient,
    signed_verifier: rsa.RSAPrivateKey,
    db_session: Session,
) -> None:
    owner_id, author_id, other_id = uuid4(), uuid4(), uuid4()
    home = _create_home(client, signed_verifier, owner_id)
    _add_member(client, signed_verifier, db_session, home["id"], author_id, "Author")
    _add_member(client, signed_verifier, db_session, home["id"], other_id, "Other")
    task = _add_task(client, signed_verifier, author_id, home["id"], "Dishes")
    path = f"/api/v1/homes/{home['id']}/tasks/{task['id']}"

    assert (
        client.patch(path, json={"title": "Wash"}, headers=_headers(signed_verifier, other_id)).status_code
        == 403
    )
    edited = client.patch(
        path, json={"title": "Wash"}, headers=_headers(signed_verifier, owner_id)
    )
    assert edited.status_code == 200
    assert edited.json()["title"] == "Wash"
    assert client.delete(path, headers=_headers(signed_verifier, other_id)).status_code == 403

    archived = client.patch(
        path, json={"archived": True}, headers=_headers(signed_verifier, author_id)
    )
    assert archived.status_code == 200
    assert archived.json()["archived"] is True
    assert (
        client.get(
            f"/api/v1/homes/{home['id']}/tasks?status=all",
            headers=_headers(signed_verifier, owner_id),
        ).json()["items"]
        == []
    )
    assert (
        len(
            client.get(
                f"/api/v1/homes/{home['id']}/tasks?status=all&include_archived=true",
                headers=_headers(signed_verifier, owner_id),
            ).json()["items"]
        )
        == 1
    )
    assert client.delete(path, headers=_headers(signed_verifier, author_id)).status_code == 204


def test_task_filters_by_status_and_assignee(
    client: TestClient,
    signed_verifier: rsa.RSAPrivateKey,
    db_session: Session,
) -> None:
    owner_id, member_id = uuid4(), uuid4()
    home = _create_home(client, signed_verifier, owner_id)
    _add_member(client, signed_verifier, db_session, home["id"], member_id, "Member")
    first = _add_task(client, signed_verifier, owner_id, home["id"], "One", member_id)
    _add_task(client, signed_verifier, owner_id, home["id"], "Two")
    client.patch(
        f"/api/v1/homes/{home['id']}/tasks/{first['id']}",
        json={"completed": True},
        headers=_headers(signed_verifier, owner_id),
    )
    base = f"/api/v1/homes/{home['id']}/tasks"
    key = _headers(signed_verifier, owner_id)

    assert len(client.get(base, headers=key).json()["items"]) == 1
    assert len(client.get(f"{base}?status=completed", headers=key).json()["items"]) == 1
    assert len(client.get(f"{base}?status=all", headers=key).json()["items"]) == 2
    assert (
        len(
            client.get(f"{base}?status=all&assignee_id={member_id}", headers=key).json()["items"]
        )
        == 1
    )


def test_dashboard_reports_real_counts_balance_and_overdue(
    client: TestClient,
    signed_verifier: rsa.RSAPrivateKey,
    db_session: Session,
) -> None:
    owner_id, member_id = uuid4(), uuid4()
    home = _create_home(client, signed_verifier, owner_id)
    _add_member(client, signed_verifier, db_session, home["id"], member_id, "Member")
    client.post(
        f"/api/v1/homes/{home['id']}/expenses",
        json={
            "title": "Groceries",
            "amount_minor": 1000,
            "spent_on": str(date.today()),
        },
        headers={**_headers(signed_verifier, owner_id), "Idempotency-Key": str(uuid4())},
    )
    _add_item(client, signed_verifier, owner_id, home["id"], "Milk")
    yesterday = date.today() - timedelta(days=1)
    _add_task(client, signed_verifier, owner_id, home["id"], "Take out bins", member_id, yesterday)

    key = _headers(signed_verifier, owner_id)
    response = client.get(f"/api/v1/homes/{home['id']}/dashboard", headers=key)
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["balance_minor"] == 500
    assert data["currency"] == "PLN"
    assert data["open_shopping_count"] == 1
    assert data["open_task_count"] == 1
    assert data["overdue_task_count"] == 1
    assert data["shopping_items"][0]["name"] == "Milk"
    assert data["tasks"][0]["is_overdue"] is True

    member_data = client.get(
        f"/api/v1/homes/{home['id']}/dashboard", headers=_headers(signed_verifier, member_id)
    ).json()
    assert member_data["balance_minor"] == -500


def test_dashboard_has_empty_state(
    client: TestClient, signed_verifier: rsa.RSAPrivateKey
) -> None:
    owner_id = uuid4()
    home = _create_home(client, signed_verifier, owner_id)
    response = client.get(
        f"/api/v1/homes/{home['id']}/dashboard", headers=_headers(signed_verifier, owner_id)
    )
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["balance_minor"] == 0
    assert data["open_shopping_count"] == 0
    assert data["open_task_count"] == 0
    assert data["overdue_task_count"] == 0
    assert data["shopping_items"] == []
    assert data["tasks"] == []
