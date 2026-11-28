def test_settlements_full_and_custom(client):
    # Setup bank account and person
    acc_res = client.post(
        "/api/v1/accounts",
        json={"bank_name": "ICICI", "account_number": "ICICI999", "current_balance": 2000.00},
    )
    acc_id = acc_res.json()["id"]

    p_res = client.post("/api/v1/persons", json={"name": "Emma"})
    emma_id = p_res.json()["id"]

    # Self pays 1000, Emma owes 600
    client.post(
        "/api/v1/transactions",
        json={
            "type": "EXPENSE",
            "amount": 1000.00,
            "my_share_amount": 400.00,
            "description": "Lunch",
            "transaction_at": "2026-11-26T12:00:00Z",
            "category_id": 1,
            "bank_account_id": acc_id,
            "splits": [{"person_id": emma_id, "share_amount": 600.00}],
        },
    )

    # 1. Reject overpayment in custom mode: Emma owes 600, trying to settle 601
    overpay = client.post(
        "/api/v1/settlements",
        json={
            "person_id": emma_id,
            "mode": "CUSTOM",
            "amount": 601.00,
            "bank_account_id": acc_id,
        },
    )
    assert overpay.status_code == 400
    assert "cannot exceed" in overpay.json()["error"]["message"]

    # 2. Custom partial settlement: Emma pays 200
    custom_res = client.post(
        "/api/v1/settlements",
        json={
            "person_id": emma_id,
            "mode": "CUSTOM",
            "amount": 200.00,
            "bank_account_id": acc_id,
            "note": "Partial GPay",
        },
    )
    assert custom_res.status_code == 201
    assert custom_res.json()["direction"] == "RECEIVED_FROM_PERSON"
    assert custom_res.json()["amount"] == 200.00
    assert custom_res.json()["updated_net_balance"] == 400.00

    # Bank account credited by 200: (2000 - 1000 + 200 = 1200)
    acc_check = client.get(f"/api/v1/accounts/{acc_id}").json()
    assert acc_check["current_balance"] == 1200.00

    # 3. Full settlement for the remaining 400
    full_res = client.post(
        "/api/v1/settlements",
        json={
            "person_id": emma_id,
            "mode": "FULL",
            "bank_account_id": acc_id,
        },
    )
    assert full_res.status_code == 201
    assert full_res.json()["amount"] == 400.00
    assert full_res.json()["updated_net_balance"] == 0.0

    # Bank account credited by 400 -> 1600.00
    acc_check2 = client.get(f"/api/v1/accounts/{acc_id}").json()
    assert acc_check2["current_balance"] == 1600.00

    # Emma's dashboard is now fully settled
    e_dash = client.get(f"/api/v1/persons/{emma_id}/dashboard").json()
    assert e_dash["summary"]["net_balance"] == 0.0
    assert e_dash["summary"]["status"] == "SETTLED"
    assert len(e_dash["ledger"]) == 3  # 1 tx + 2 settlements

    # 4. Attempting to settle when already settled returns 400
    settled_res = client.post(
        "/api/v1/settlements",
        json={"person_id": emma_id, "mode": "FULL"},
    )
    assert settled_res.status_code == 400
    assert "already fully settled" in settled_res.json()["error"]["message"]
