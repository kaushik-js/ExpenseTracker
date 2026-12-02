import hashlib
import sqlite3
import tempfile
import os


def _hex(label: str) -> str:
    return hashlib.sha256(label.encode("utf-8")).hexdigest()


def test_legacy_migration_empty_then_populated_and_claim_once(client):
    # Initially fresh test DB has no user data
    res = client.get("/api/v1/migration/legacy-status")
    assert res.status_code == 200
    body = res.json()
    assert body["has_legacy_data"] is False
    assert body["claimed"] is False

    # Cannot claim when no legacy data exists
    claim_empty = client.post("/api/v1/migration/claim-legacy")
    assert claim_empty.status_code == 404

    # Populate some legacy data
    acc = client.post(
        "/api/v1/accounts",
        json={"bank_name": "Legacy Bank", "account_number": "1234", "account_type": "SAVINGS", "current_balance": 1000},
    )
    assert acc.status_code == 201

    status_after = client.get("/api/v1/migration/legacy-status").json()
    assert status_after["has_legacy_data"] is True
    assert status_after["claimed"] is False
    assert status_after["summary"]["accounts"] == 1

    # Claim legacy DB -> returns valid SQLite binary & marks claimed
    claim_res = client.post("/api/v1/migration/claim-legacy")
    assert claim_res.status_code == 200
    assert len(claim_res.content) > 0

    fd, tmp_path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    try:
        with open(tmp_path, "wb") as f:
            f.write(claim_res.content)
        check_conn = sqlite3.connect(tmp_path)
        banks = [r[0] for r in check_conn.execute("SELECT bank_name FROM bank_accounts").fetchall()]
        check_conn.close()
        assert "Legacy Bank" in banks
    finally:
        os.remove(tmp_path)

    # Second claim from another device must be blocked (409)
    claim_again = client.post("/api/v1/migration/claim-legacy")
    assert claim_again.status_code == 409

    status_claimed = client.get("/api/v1/migration/legacy-status").json()
    assert status_claimed["claimed"] is True


def test_encrypted_sync_channel_lifecycle_and_conflict(client):
    channel_id = _hex("channel:EXP-TEST-CODE")
    owner_hash = _hex("owner:EXP-TEST-CODE")
    wrong_owner = _hex("owner:WRONG-CODE")

    # Meta for nonexistent channel
    m0 = client.get(f"/api/v1/sync/{channel_id}/meta")
    assert m0.status_code == 200
    assert m0.json()["exists"] is False

    # Initial push
    p1 = client.put(
        f"/api/v1/sync/{channel_id}",
        json={
            "version": 1,
            "expected_version": 0,
            "ciphertext_b64": "ZW5jcnlwdGVkLXYx",
            "iv_b64": "MTIzNDU2Nzg5MDEy",
            "owner_token_hash": owner_hash,
        },
    )
    assert p1.status_code == 200
    assert p1.json()["version"] == 1

    # Pull from second device
    pulled = client.get(f"/api/v1/sync/{channel_id}")
    assert pulled.status_code == 200
    assert pulled.json()["version"] == 1
    assert pulled.json()["ciphertext_b64"] == "ZW5jcnlwdGVkLXYx"

    # Update with matching expected_version
    p2 = client.put(
        f"/api/v1/sync/{channel_id}",
        json={
            "version": 2,
            "expected_version": 1,
            "ciphertext_b64": "ZW5jcnlwdGVkLXYy",
            "iv_b64": "MTIzNDU2Nzg5MDEz",
            "owner_token_hash": owner_hash,
        },
    )
    assert p2.status_code == 200
    assert p2.json()["version"] == 2

    # Stale expected_version returns 409 conflict
    conflict = client.put(
        f"/api/v1/sync/{channel_id}",
        json={
            "version": 2,
            "expected_version": 1,
            "ciphertext_b64": "c3RhbGU=",
            "iv_b64": "MTIzNDU2Nzg5MDE0",
            "owner_token_hash": owner_hash,
        },
    )
    assert conflict.status_code == 409

    # Wrong owner token cannot overwrite or delete
    bad_push = client.put(
        f"/api/v1/sync/{channel_id}",
        json={
            "version": 3,
            "expected_version": 2,
            "ciphertext_b64": "aGFjaw==",
            "iv_b64": "MTIzNDU2Nzg5MDE1",
            "owner_token_hash": wrong_owner,
        },
    )
    assert bad_push.status_code == 403

    bad_del = client.delete(
        f"/api/v1/sync/{channel_id}",
        headers={"x-sync-owner-hash": wrong_owner},
    )
    assert bad_del.status_code == 403

    # Valid owner delete works
    good_del = client.delete(
        f"/api/v1/sync/{channel_id}",
        headers={"x-sync-owner-hash": owner_hash},
    )
    assert good_del.status_code == 200
    assert client.get(f"/api/v1/sync/{channel_id}/meta").json()["exists"] is False
