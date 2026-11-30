from datetime import date
from typing import Any
from uuid import UUID, uuid4

from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from helpers import auth_headers, signing_key, signed_verifier


def _home(client: TestClient, key: rsa.RSAPrivateKey, owner: UUID) -> dict[str, Any]:
    response = client.post(
        "/api/v1/homes", json={"name": "Flat"}, headers=auth_headers(key, owner)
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
) -> None:
    from app.models import Profile

    invite = client.post(
        f"/api/v1/homes/{home_id}/invites", json={}, headers=auth_headers(key, owner)
    )
    assert invite.status_code == 201, invite.text
    db_session.add(Profile(id=member, display_name="Mira"))
    db_session.flush()
    accepted = client.post(
        "/api/v1/invites/accept",
        json={"token": invite.json()["token"]},
        headers=auth_headers(key, member),
    )
    assert accepted.status_code == 200, accepted.text


def _post_expense(
    client: TestClient,
    key: rsa.RSAPrivateKey,
    user: UUID,
    home_id: str,
    payload: dict[str, Any],
) -> Any:
    return client.post(
        f"/api/v1/homes/{home_id}/expenses",
        json=payload,
        headers={**auth_headers(key, user), "Idempotency-Key": str(uuid4())},
    )


def test_expense_create_rejects_frontend_amount_key(
    client: TestClient,
    signed_verifier: rsa.RSAPrivateKey,
) -> None:
    owner = uuid4()
    home = _home(client, signed_verifier, owner)
    response = _post_expense(
        client,
        signed_verifier,
        owner,
        home["id"],
        {
            "amount": 1000,
            "title": "Milk",
            "payer_id": str(owner),
            "spent_on": str(date.today()),
            "category": "Goods",
            "description": None,
        },
    )
    assert response.status_code == 422, response.text
    body = response.json()
    assert body["error"]["code"] == "validation_error"
    assert "amount_minor" in body["error"]["fields"]


def test_expense_validation_errors_are_field_specific(
    client: TestClient,
    signed_verifier: rsa.RSAPrivateKey,
) -> None:
    owner = uuid4()
    home = _home(client, signed_verifier, owner)
    base = {
        "amount_minor": 1000,
        "title": "Milk",
        "payer_id": str(owner),
        "spent_on": str(date.today()),
        "category": "Goods",
    }
    cases = [
        ({**base, "amount_minor": 0}, "amount_minor"),
        ({**base, "description": ""}, "description"),
        ({**base, "spent_on": "\u003cPII type=\"DATE\" id=\"57\"/\u003e"}, "spent_on"),
        ({**base, "payer_id": "Zodiak"}, "payer_id"),
    ]
    for payload, field in cases:
        response = _post_expense(client, signed_verifier, owner, home["id"], payload)
        assert response.status_code == 422, response.text
        assert field in response.json()["error"]["fields"]


def test_expense_create_and_edit_keep_equal_shares(
    client: TestClient,
    db_session: Session,
    signed_verifier: rsa.RSAPrivateKey,
) -> None:
    owner, member = uuid4(), uuid4()
    home = _home(client, signed_verifier, owner)
    _join(client, signed_verifier, db_session, owner, home["id"], member)

    created = _post_expense(
        client,
        signed_verifier,
        owner,
        home["id"],
        {
            "amount_minor": 1000,
            "title": "Milk",
            "payer_id": str(owner),
            "spent_on": str(date.today()),
            "category": "Goods",
            "description": None,
        },
    )
    assert created.status_code == 201, created.text
    expense = created.json()
    assert expense["amount_minor"] == 1000
    assert sorted((share["user_id"], share["amount_minor"]) for share in expense["shares"]) == sorted([
        (str(member), 500),
        (str(owner), 500),
    ])

    edited = client.patch(
        f"/api/v1/homes/{home['id']}/expenses/{expense['id']}",
        json={"amount_minor": 1500},
        headers=auth_headers(signed_verifier, owner),
    )
    assert edited.status_code == 200, edited.text
    assert edited.json()["amount_minor"] == 1500
    assert sorted((share["user_id"], share["amount_minor"]) for share in edited.json()["shares"]) == sorted([
        (str(member), 750),
        (str(owner), 750),
    ])
