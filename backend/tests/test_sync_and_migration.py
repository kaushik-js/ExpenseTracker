import os
import sqlite3
import tempfile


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
