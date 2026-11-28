def test_bank_account_crud(client):
    # 1. Create account
    res = client.post(
        "/api/v1/accounts",
        json={
            "bank_name": "HDFC Bank",
            "account_number": "XXXX1234",
            "account_type": "SAVINGS",
            "current_balance": 10000.50,
        },
    )
    assert res.status_code == 201
    data = res.json()
    assert data["id"] is not None
    assert data["bank_name"] == "HDFC Bank"
    assert data["current_balance"] == 10000.50
    acc_id = data["id"]

    # 2. Get account by ID
    res = client.get(f"/api/v1/accounts/{acc_id}")
    assert res.status_code == 200
    assert res.json()["account_number"] == "XXXX1234"

    # 3. List accounts
    res = client.get("/api/v1/accounts")
    assert res.status_code == 200
    list_data = res.json()
    assert len(list_data["items"]) == 1
    assert list_data["total_balance"] == 10000.50

    # 4. Update account
    res = client.patch(
        f"/api/v1/accounts/{acc_id}",
        json={"current_balance": 15000.00, "bank_name": "HDFC Salary"},
    )
    assert res.status_code == 200
    assert res.json()["current_balance"] == 15000.00
    assert res.json()["bank_name"] == "HDFC Salary"

    # 5. Delete account
    res = client.delete(f"/api/v1/accounts/{acc_id}")
    assert res.status_code == 204

    # 6. Verify 404 after deletion
    res = client.get(f"/api/v1/accounts/{acc_id}")
    assert res.status_code == 404
