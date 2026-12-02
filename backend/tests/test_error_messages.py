def test_validation_error_messages_are_specific(client):
    acc = client.post(
        "/api/v1/accounts",
        json={"bank_name": "ValBank", "account_number": "VB1", "current_balance": 1000.0},
    ).json()
    p = client.post("/api/v1/persons", json={"name": "Mohan"}).json()

    # 1. INCOME with splits -> specific explanation in error.message
    res = client.post(
        "/api/v1/transactions",
        json={
            "type": "INCOME",
            "amount": 150.0,
            "my_share_amount": 100.0,
            "description": "Invalid split income",
            "transaction_at": "2026-12-02T18:56:00Z",
            "category_id": 1,
            "bank_account_id": acc["id"],
            "splits": [{"person_id": p["id"], "share_amount": 50.0}],
        },
    )
    assert res.status_code == 422
    body = res.json()
    assert "error" in body
    assert body["error"]["code"] == "VALIDATION_ERROR"
    assert "Splits are only supported for EXPENSE transactions" in body["error"]["message"]

    # 2. Field-level validation error (amount <= 0) -> uses human field label
    res_amt = client.post(
        "/api/v1/transactions",
        json={
            "type": "EXPENSE",
            "amount": 0,
            "my_share_amount": 0,
            "description": "Zero",
            "transaction_at": "2026-12-02T18:56:00Z",
            "category_id": 1,
            "bank_account_id": acc["id"],
            "splits": [],
        },
    )
    assert res_amt.status_code == 422
    assert "Total Amount:" in res_amt.json()["error"]["message"]

    # 3. Missing bank account on Self-paid EXPENSE or INCOME -> specific message
    res_bank = client.post(
        "/api/v1/transactions",
        json={
            "type": "EXPENSE",
            "amount": 100.0,
            "my_share_amount": 100.0,
            "description": "No bank",
            "transaction_at": "2026-12-02T18:56:00Z",
            "category_id": 1,
            "splits": [],
        },
    )
    assert res_bank.status_code == 422
    assert "Account / Card is required" in res_bank.json()["error"]["message"]

    # 4. Blank description or invalid date -> specific message
    res_desc = client.post(
        "/api/v1/transactions",
        json={
            "type": "EXPENSE",
            "amount": 100.0,
            "my_share_amount": 100.0,
            "description": "   ",
            "transaction_at": "not-a-date",
            "category_id": 1,
            "bank_account_id": acc["id"],
            "splits": [],
        },
    )
    assert res_desc.status_code == 422
    assert "Description" in res_desc.json()["error"]["message"]
    assert "Date & Time" in res_desc.json()["error"]["message"]

    # 5. Split sum mismatch -> includes exact amounts
    res_split = client.post(
        "/api/v1/transactions",
        json={
            "type": "EXPENSE",
            "amount": 200.0,
            "my_share_amount": 100.0,
            "description": "Snacks",
            "transaction_at": "2026-12-02T18:56:00Z",
            "category_id": 1,
            "bank_account_id": acc["id"],
            "splits": [{"person_id": p["id"], "share_amount": 50.0}],
        },
    )
    assert res_split.status_code == 422
    msg = res_split.json()["error"]["message"]
    assert "100.00" in msg and "50.00" in msg and "200.00" in msg
