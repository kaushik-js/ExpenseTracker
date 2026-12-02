def test_validation_error_messages_are_specific(client):
    p = client.post("/api/v1/persons", json={"name": "Mohan"}).json()

    # 1. INCOME paid by another person -> specific explanation in error.message
    res = client.post(
        "/api/v1/transactions",
        json={
            "type": "INCOME",
            "amount": 150.0,
            "my_share_amount": 150.0,
            "description": "Mohan tickets",
            "transaction_at": "2026-12-02T18:56:00Z",
            "category_id": 1,
            "paid_by_person_id": p["id"],
            "splits": [],
        },
    )
    assert res.status_code == 422
    body = res.json()
    assert "error" in body
    assert body["error"]["code"] == "VALIDATION_ERROR"
    assert "INCOME transaction cannot be marked as paid by another contact" in body["error"]["message"]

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
            "splits": [],
        },
    )
    assert res_amt.status_code == 422
    assert "Total Amount:" in res_amt.json()["error"]["message"]

    # 3. Split sum mismatch -> includes exact amounts
    res_split = client.post(
        "/api/v1/transactions",
        json={
            "type": "EXPENSE",
            "amount": 200.0,
            "my_share_amount": 100.0,
            "description": "Snacks",
            "transaction_at": "2026-12-02T18:56:00Z",
            "category_id": 1,
            "splits": [{"person_id": p["id"], "share_amount": 50.0}],
        },
    )
    assert res_split.status_code == 422
    msg = res_split.json()["error"]["message"]
    assert "100.00" in msg and "50.00" in msg and "200.00" in msg
