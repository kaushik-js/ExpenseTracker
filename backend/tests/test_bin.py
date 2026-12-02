from app.core.database import get_connection


def test_unified_bin_soft_delete_and_restore_all_entities(client):
    # 1. Verify default bin retention days = 7
    prof = client.get("/api/v1/profile").json()
    assert prof["bin_retention_days"] == 7

    # 2. Create account, category, contact, transaction, settlement, transfer
    acc1 = client.post(
        "/api/v1/accounts",
        json={"bank_name": "Bin Bank 1", "account_number": "BB1", "current_balance": 5000.00},
    ).json()
    acc2 = client.post(
        "/api/v1/accounts",
        json={"bank_name": "Bin Bank 2", "account_number": "BB2", "current_balance": 1000.00},
    ).json()
    cat = client.post(
        "/api/v1/categories",
        json={"name": "BinCategory", "type": "EXPENSE"},
    ).json()
    person = client.post("/api/v1/persons", json={"name": "BinUser"}).json()

    tx = client.post(
        "/api/v1/transactions",
        json={
            "type": "EXPENSE",
            "amount": 1000.00,
            "my_share_amount": 400.00,
            "description": "Bin Dinner",
            "transaction_at": "2026-12-01T18:00:00Z",
            "category_id": cat["id"],
            "bank_account_id": acc1["id"],
            "splits": [{"person_id": person["id"], "share_amount": 600.00}],
        },
    ).json()

    settle = client.post(
        "/api/v1/settlements",
        json={"person_id": person["id"], "mode": "CUSTOM", "amount": 200.00, "bank_account_id": acc1["id"]},
    ).json()

    transfer = client.post(
        "/api/v1/transfers",
        json={
            "from_account_id": acc1["id"],
            "to_account_id": acc2["id"],
            "amount": 500.00,
            "transfer_at": "2026-12-01T19:00:00Z",
        },
    ).json()

    # Check balances before deleting:
    # acc1: 5000 - 1000 (tx) + 200 (settle) - 500 (transfer) = 3700
    # acc2: 1000 + 500 (transfer) = 1500
    assert client.get(f"/api/v1/accounts/{acc1['id']}").json()["current_balance"] == 3700.00
    assert client.get(f"/api/v1/accounts/{acc2['id']}").json()["current_balance"] == 1500.00

    # 3. Soft-delete transfer, settlement, transaction (then category & person & acc2)
    assert client.delete(f"/api/v1/transfers/{transfer['id']}").status_code == 204
    assert client.delete(f"/api/v1/settlements/{settle['id']}").status_code == 204
    assert client.delete(f"/api/v1/transactions/{tx['id']}").status_code == 204

    # Now acc1 should be back to 5000.00 and acc2 back to 1000.00
    assert client.get(f"/api/v1/accounts/{acc1['id']}").json()["current_balance"] == 5000.00
    assert client.get(f"/api/v1/accounts/{acc2['id']}").json()["current_balance"] == 1000.00

    # Category and person can now be soft-deleted since no active references remain
    assert client.delete(f"/api/v1/categories/{cat['id']}").status_code == 204
    assert client.delete(f"/api/v1/persons/{person['id']}").status_code == 204
    assert client.delete(f"/api/v1/accounts/{acc2['id']}").status_code == 204

    # 4. Verify all 6 entities appear in Unified Bin
    bin_res = client.get("/api/v1/bin").json()
    assert bin_res["total_count"] == 6
    entity_types = {item["entity_type"] for item in bin_res["items"]}
    assert entity_types == {"transfer", "settlement", "transaction", "category", "person", "account"}

    # Restoring transaction while its category is in the bin should fail with 400
    bad_restore = client.post(f"/api/v1/bin/transaction/{tx['id']}/restore")
    assert bad_restore.status_code == 400

    # 5. Restore category, person, acc2, then transaction, settlement, transfer
    assert client.post(f"/api/v1/bin/category/{cat['id']}/restore").status_code == 200
    assert client.post(f"/api/v1/bin/person/{person['id']}/restore").status_code == 200
    assert client.post(f"/api/v1/bin/account/{acc2['id']}/restore").status_code == 200
    assert client.post(f"/api/v1/bin/transaction/{tx['id']}/restore").status_code == 200
    assert client.post(f"/api/v1/bin/settlement/{settle['id']}/restore").status_code == 200
    assert client.post(f"/api/v1/bin/transfer/{transfer['id']}/restore").status_code == 200

    # Bin should now be empty and balances restored to exact pre-delete state
    assert client.get("/api/v1/bin").json()["total_count"] == 0
    assert client.get(f"/api/v1/accounts/{acc1['id']}").json()["current_balance"] == 3700.00
    assert client.get(f"/api/v1/accounts/{acc2['id']}").json()["current_balance"] == 1500.00
    assert client.get(f"/api/v1/persons/{person['id']}/dashboard").json()["summary"]["net_balance"] == 400.00


def test_unified_bin_auto_purge_and_empty_bin(client, test_db):
    # Update retention preference to 3 days
    prof_res = client.patch("/api/v1/profile", json={"bin_retention_days": 3})
    assert prof_res.status_code == 200
    assert prof_res.json()["bin_retention_days"] == 3

    p1 = client.post("/api/v1/persons", json={"name": "Old Deleted Contact"}).json()
    p2 = client.post("/api/v1/persons", json={"name": "Recent Deleted Contact"}).json()

    assert client.delete(f"/api/v1/persons/{p1['id']}").status_code == 204
    assert client.delete(f"/api/v1/persons/{p2['id']}").status_code == 204

    # Backdate p1's deleted_at to 5 days ago (older than 3-day retention)
    conn = get_connection(test_db)
    try:
        conn.execute(
            "UPDATE persons SET deleted_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-5 days') WHERE id = ?",
            (p1["id"],),
        )
        conn.commit()
    finally:
        conn.close()

    # Fetching bin should auto-purge p1 while retaining p2
    bin_res = client.get("/api/v1/bin").json()
    assert bin_res["auto_purged_count"] == 1
    assert bin_res["total_count"] == 1
    assert bin_res["items"][0]["entity_id"] == p2["id"]
    assert bin_res["items"][0]["days_remaining"] == 3

    # Empty bin clears p2 permanently
    empty_res = client.delete("/api/v1/bin")
    assert empty_res.status_code == 200
    assert empty_res.json()["purged_count"] == 1
    assert client.get("/api/v1/bin").json()["total_count"] == 0
