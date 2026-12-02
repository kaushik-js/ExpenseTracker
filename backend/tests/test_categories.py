def test_category_crud_and_in_use_protection(client):
    # 1. Create custom category
    res = client.post(
        "/api/v1/categories",
        json={"name": "Gym & Fitness", "type": "EXPENSE", "icon": "dumbbell"},
    )
    assert res.status_code == 201
    cat_id = res.json()["id"]

    # 2. Modify category
    patch_res = client.patch(
        f"/api/v1/categories/{cat_id}",
        json={"name": "Fitness & Health", "type": "BOTH", "icon": "heart"},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["name"] == "Fitness & Health"
    assert patch_res.json()["type"] == "BOTH"

    # 3. Create a bank account and transaction using this category
    acc = client.post(
        "/api/v1/accounts",
        json={"bank_name": "Test Bank", "account_number": "TB1", "current_balance": 1000.00},
    ).json()

    tx_res = client.post(
        "/api/v1/transactions",
        json={
            "type": "EXPENSE",
            "amount": 250.00,
            "my_share_amount": 250.00,
            "description": "Gym membership",
            "transaction_at": "2026-11-28T10:00:00Z",
            "category_id": cat_id,
            "bank_account_id": acc["id"],
            "splits": [],
        },
    )
    assert tx_res.status_code == 201
    tx_id = tx_res.json()["id"]

    # 4. Attempting to delete category should fail with 400 because it is in use
    del_res = client.delete(f"/api/v1/categories/{cat_id}")
    assert del_res.status_code == 400
    assert "used by 1 transaction" in del_res.json()["error"]["message"]

    # 5. Delete transaction first
    client.delete(f"/api/v1/transactions/{tx_id}")

    # 6. Now deleting category should succeed
    del_res2 = client.delete(f"/api/v1/categories/{cat_id}")
    assert del_res2.status_code == 204

    # Verify not found
    cats = client.get("/api/v1/categories").json()
    assert not any(c["id"] == cat_id for c in cats)
