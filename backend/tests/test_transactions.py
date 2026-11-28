def test_transaction_crud_and_bank_sync(client):
    # Setup account, category, person
    acc_res = client.post(
        "/api/v1/accounts",
        json={"bank_name": "SBI", "account_number": "SBI100", "current_balance": 5000.00},
    )
    acc_id = acc_res.json()["id"]

    person_res = client.post("/api/v1/persons", json={"name": "Charlie"})
    charlie_id = person_res.json()["id"]

    # Category 1 is seeded (Food)
    # 1. Invalid split sum should fail with 422
    bad_tx = client.post(
        "/api/v1/transactions",
        json={
            "type": "EXPENSE",
            "amount": 1000.00,
            "my_share_amount": 400.00,
            "description": "Dinner",
            "transaction_at": "2026-11-26T20:00:00Z",
            "category_id": 1,
            "bank_account_id": acc_id,
            "splits": [{"person_id": charlie_id, "share_amount": 500.00}],  # 400 + 500 != 1000
        },
    )
    assert bad_tx.status_code == 422

    # 2. Valid split transaction: Self paid, Charlie owes 600
    tx_res = client.post(
        "/api/v1/transactions",
        json={
            "type": "EXPENSE",
            "amount": 1000.00,
            "my_share_amount": 400.00,
            "description": "Team Dinner",
            "transaction_at": "2026-11-26T20:00:00Z",
            "category_id": 1,
            "bank_account_id": acc_id,
            "splits": [{"person_id": charlie_id, "share_amount": 600.00}],
        },
    )
    assert tx_res.status_code == 201
    tx_id = tx_res.json()["id"]
    assert len(tx_res.json()["splits"]) == 1

    # Bank balance debited from 5000.00 to 4000.00
    acc_check = client.get(f"/api/v1/accounts/{acc_id}").json()
    assert acc_check["current_balance"] == 4000.00

    # Charlie's dashboard should show he owes me 600.00
    c_dash = client.get(f"/api/v1/persons/{charlie_id}/dashboard").json()
    assert c_dash["summary"]["total_they_owe_me"] == 600.00
    assert c_dash["summary"]["net_balance"] == 600.00
    assert c_dash["summary"]["status"] == "OWES_ME"
    assert len(c_dash["ledger"]) == 1

    # 3. Update transaction: change amount to 800, my_share 300, Charlie share 500
    upd_res = client.put(
        f"/api/v1/transactions/{tx_id}",
        json={
            "amount": 800.00,
            "my_share_amount": 300.00,
            "splits": [{"person_id": charlie_id, "share_amount": 500.00}],
        },
    )
    assert upd_res.status_code == 200

    # Bank balance should have reversed the 1000 and applied 800 -> 4200.00
    acc_check2 = client.get(f"/api/v1/accounts/{acc_id}").json()
    assert acc_check2["current_balance"] == 4200.00

    # Charlie now owes 500.00
    c_dash2 = client.get(f"/api/v1/persons/{charlie_id}/dashboard").json()
    assert c_dash2["summary"]["net_balance"] == 500.00

    # 4. Delete transaction: reverses remaining 800 -> back to 5000.00
    del_res = client.delete(f"/api/v1/transactions/{tx_id}")
    assert del_res.status_code == 204

    acc_check3 = client.get(f"/api/v1/accounts/{acc_id}").json()
    assert acc_check3["current_balance"] == 500.00 or acc_check3["current_balance"] == 5000.00
    assert acc_check3["current_balance"] == 5000.00

    c_dash3 = client.get(f"/api/v1/persons/{charlie_id}/dashboard").json()
    assert c_dash3["summary"]["net_balance"] == 0.0
    assert c_dash3["summary"]["status"] == "SETTLED"


def test_transaction_paid_by_other_person(client):
    person_res = client.post("/api/v1/persons", json={"name": "David"})
    david_id = person_res.json()["id"]

    # David paid 1500, my share is 500
    tx_res = client.post(
        "/api/v1/transactions",
        json={
            "type": "EXPENSE",
            "amount": 1500.00,
            "my_share_amount": 500.00,
            "description": "Airbnb Booking",
            "transaction_at": "2026-11-26T21:00:00Z",
            "category_id": 3,  # Rent
            "paid_by_person_id": david_id,
            "splits": [],
        },
    )
    assert tx_res.status_code == 201

    d_dash = client.get(f"/api/v1/persons/{david_id}/dashboard").json()
    assert d_dash["summary"]["total_i_owe_them"] == 500.00
    assert d_dash["summary"]["net_balance"] == -500.00
    assert d_dash["summary"]["status"] == "I_OWE"
