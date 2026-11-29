from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Invite, Membership, Profile
from helpers import DEFAULT_EMAIL, auth_headers, signing_key, signed_verifier


def _create_home(client: TestClient, signing_key: rsa.RSAPrivateKey, user_id: UUID) -> dict:
    response = client.post(
        "/api/v1/homes", json={"name": "Flat"}, headers=auth_headers(signing_key, user_id)
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_homes_requires_authentication(client: TestClient) -> None:
    assert client.get("/api/v1/homes").status_code == 401


def test_create_home_bootstraps_profile_and_owner_membership(
    client: TestClient, signed_verifier: rsa.RSAPrivateKey, db_session: Session
) -> None:
    user_id = uuid4()
    home = _create_home(client, signed_verifier, user_id)

    assert home["name"] == "Flat"
    assert home["currency"] == "PLN"
    assert home["time_zone"] == "Europe/Warsaw"

    profile = db_session.get(Profile, user_id)
    assert profile is not None
    assert profile.display_name == DEFAULT_EMAIL.split("@", 1)[0]

    membership = db_session.execute(
        select(Membership).where(
            Membership.home_id == UUID(home["id"]), Membership.user_id == user_id
        )
    ).scalar_one()
    assert membership.role == "owner"
    assert membership.is_active is True


def test_nonmember_gets_404_and_member_cannot_edit_settings(
    client: TestClient, signed_verifier: rsa.RSAPrivateKey, db_session: Session
) -> None:
    owner_id, member_id, outsider_id = uuid4(), uuid4(), uuid4()
    home = _create_home(client, signed_verifier, owner_id)
    home_id = home["id"]

    db_session.add(Profile(id=member_id, display_name="Member"))
    db_session.flush()
    db_session.add(
        Membership(
            id=uuid4(),
            home_id=UUID(home_id),
            user_id=member_id,
            role="member",
            is_active=True,
        )
    )
    db_session.commit()

    member_headers = auth_headers(signed_verifier, member_id)
    outsider_headers = auth_headers(signed_verifier, outsider_id)

    assert client.get(f"/api/v1/homes/{home_id}", headers=member_headers).status_code == 200
    assert (
        client.patch(
            f"/api/v1/homes/{home_id}", json={"name": "Other"}, headers=member_headers
        ).status_code
        == 403
    )
    assert client.get(f"/api/v1/homes/{home_id}", headers=outsider_headers).status_code == 404
    assert (
        client.get(f"/api/v1/homes/{uuid4()}", headers=member_headers).status_code == 404
    )


def test_owner_can_create_and_revoke_invite(
    client: TestClient, signed_verifier: rsa.RSAPrivateKey,
) -> None:
    owner_id = uuid4()
    home = _create_home(client, signed_verifier, owner_id)
    owner_headers = auth_headers(signed_verifier, owner_id)

    created = client.post(
        f"/api/v1/homes/{home['id']}/invites", json={}, headers=owner_headers
    )
    assert created.status_code == 201, created.text
    invite = created.json()
    assert invite["token"]

    listed = client.get(f"/api/v1/homes/{home['id']}/invites", headers=owner_headers)
    assert listed.status_code == 200
    assert len(listed.json()["items"]) == 1

    revoked = client.delete(
        f"/api/v1/homes/{home['id']}/invites/{invite['id']}", headers=owner_headers
    )
    assert revoked.status_code == 204

    accepted = client.post(
        "/api/v1/invites/accept",
        json={"token": invite["token"]},
        headers=auth_headers(signed_verifier, uuid4()),
    )
    assert accepted.status_code == 409


def test_expired_and_unknown_invites_are_rejected(
    client: TestClient,
    signed_verifier: rsa.RSAPrivateKey,
    db_session: Session,
) -> None:
    owner_id = uuid4()
    home = _create_home(client, signed_verifier, owner_id)
    owner_headers = auth_headers(signed_verifier, owner_id)

    created = client.post(
        f"/api/v1/homes/{home['id']}/invites", json={}, headers=owner_headers
    )
    token = created.json()["token"]
    invite = db_session.execute(select(Invite)).scalar_one()
    invite.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
    db_session.commit()

    assert (
        client.post(
            "/api/v1/invites/accept",
            json={"token": token},
            headers=owner_headers,
        ).status_code
        == 409
    )
    assert (
        client.post(
            "/api/v1/invites/accept",
            json={"token": "not-a-real-token"},
            headers=owner_headers,
        ).status_code
        == 404
    )


def test_accepted_invite_activates_membership_and_lists_home(
    client: TestClient,
    signed_verifier: rsa.RSAPrivateKey,
    db_session: Session,
) -> None:
    owner_id, invitee_id = uuid4(), uuid4()
    home = _create_home(client, signed_verifier, owner_id)
    invite_token = client.post(
        f"/api/v1/homes/{home['id']}/invites",
        json={},
        headers=auth_headers(signed_verifier, owner_id),
    ).json()["token"]

    db_session.add(Profile(id=invitee_id, display_name="Invitee"))
    db_session.flush()
    db_session.add(
        Membership(
            id=uuid4(),
            home_id=UUID(home["id"]),
            user_id=invitee_id,
            role="member",
            is_active=False,
        )
    )
    db_session.commit()

    invitee_headers = {"Authorization": auth_headers(signed_verifier, invitee_id)["Authorization"]}
    accepted = client.post(
        "/api/v1/invites/accept",
        json={"token": invite_token},
        headers=invitee_headers,
    )
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["id"] == home["id"]

    membership = db_session.execute(
        select(Membership).where(Membership.user_id == invitee_id)
    ).scalar_one()
    assert membership.is_active is True

    listed = client.get("/api/v1/homes", headers=invitee_headers)
    assert listed.status_code == 200
    assert [item["id"] for item in listed.json()["items"]] == [home["id"]]

    repeated = client.post(
        "/api/v1/invites/accept", json={"token": invite_token}, headers=invitee_headers
    )
    assert repeated.status_code == 409


def test_owner_can_remove_member_and_member_can_leave(
    client: TestClient, signed_verifier: rsa.RSAPrivateKey, db_session: Session
) -> None:
    owner_id, member_id, leaver_id = uuid4(), uuid4(), uuid4()
    home = _create_home(client, signed_verifier, owner_id)
    home_id = home["id"]
    owner_headers = auth_headers(signed_verifier, owner_id)

    for user_id in (member_id, leaver_id):
        db_session.add(Profile(id=user_id, display_name="Member"))
    db_session.flush()
    for user_id in (member_id, leaver_id):
        db_session.add(
            Membership(
                id=uuid4(), home_id=UUID(home_id), user_id=user_id, role="member"
            )
        )
    db_session.commit()

    removed = client.delete(
        f"/api/v1/homes/{home_id}/members/{member_id}", headers=owner_headers
    )
    assert removed.status_code == 204

    left = client.post(
        f"/api/v1/homes/{home_id}/leave", headers=auth_headers(signed_verifier, leaver_id)
    )
    assert left.status_code == 204

    owner_leave = client.post(f"/api/v1/homes/{home_id}/leave", headers=owner_headers)
    assert owner_leave.status_code == 409

    members = client.get(f"/api/v1/homes/{home_id}/members", headers=owner_headers)
    assert [item["user_id"] for item in members.json()["items"]] == [str(owner_id)]


def test_profile_can_be_read_and_updated(
    client: TestClient, signed_verifier: rsa.RSAPrivateKey,
) -> None:
    user_id = uuid4()
    profile_response = client.get(
        "/api/v1/profile", headers=auth_headers(signed_verifier, user_id)
    )
    assert profile_response.status_code == 200
    assert profile_response.json() == {
        "id": str(user_id),
        "display_name": DEFAULT_EMAIL.split("@", 1)[0],
    }

    updated = client.patch(
        "/api/v1/profile",
        json={"display_name": "Viktor"},
        headers=auth_headers(signed_verifier, user_id),
    )
    assert updated.status_code == 200
    assert updated.json()["display_name"] == "Viktor"
