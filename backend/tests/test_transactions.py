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


def test_transaction_clear_fields_on_update_and_column_filter_sort(client):
    acc = client.post(
        "/api/v1/accounts",
        json={"bank_name": "HDFC", "account_number": "H100", "current_balance": 3000.00},
    ).json()
    p_res = client.post("/api/v1/persons", json={"name": "Zara"}).json()
    zara_id = p_res["id"]

    # Create transaction linked to bank & paid by Zara
    tx = client.post(
        "/api/v1/transactions",
        json={
            "type": "EXPENSE",
            "amount": 500.00,
            "my_share_amount": 500.00,
            "description": "Beta Coffee",
            "transaction_at": "2026-11-10T09:00:00Z",
            "category_id": 1,
            "bank_account_id": acc["id"],
            "paid_by_person_id": zara_id,
            "splits": [],
        },
    ).json()

    # Trying to clear paid_by_person_id to Self without a bank_account_id must fail with ACCOUNT_REQUIRED
    bad_clear = client.put(
        f"/api/v1/transactions/{tx['id']}",
        json={
            "paid_by_person_id": None,
            "bank_account_id": None,
            "my_share_amount": 500.00,
            "splits": [],
        },
    )
    assert bad_clear.status_code == 400
    assert bad_clear.json()["error"]["code"] == "ACCOUNT_REQUIRED"

    # Keeping paid_by_person_id=zara_id allows clearing bank_account_id to null
    upd = client.put(
        f"/api/v1/transactions/{tx['id']}",
        json={
            "bank_account_id": None,
            "my_share_amount": 500.00,
            "splits": [],
        },
    )
    assert upd.status_code == 200
    upd_data = upd.json()
    assert upd_data["paid_by_person_id"] == zara_id
    assert upd_data["bank_account_id"] is None

    # Create two more transactions to test column filters & sorting
    dinner = client.post(
        "/api/v1/transactions",
        json={
            "type": "EXPENSE",
            "amount": 1500.00,
            "my_share_amount": 750.00,
            "description": "Alpha Dinner",
            "transaction_at": "2026-11-12T20:00:00Z",
            "category_id": 1,
            "bank_account_id": acc["id"],
            "splits": [{"person_id": zara_id, "share_amount": 750.00}],
        },
    ).json()

    # Modifying ONLY amount without updating splits must fail split sum verification
    bad_mod = client.put(
        f"/api/v1/transactions/{dinner['id']}",
        json={"amount": 1600.00},
    )
    assert bad_mod.status_code == 400
    assert bad_mod.json()["error"]["code"] == "INVALID_SPLITS"
    client.post(
        "/api/v1/transactions",
        json={
            "type": "INCOME",
            "amount": 2000.00,
            "my_share_amount": 2000.00,
            "description": "Gamma Bonus",
            "transaction_at": "2026-11-14T12:00:00Z",
            "category_id": 7,
            "bank_account_id": acc["id"],
            "splits": [],
        },
    )

    # Sort by description asc
    s_desc = client.get("/api/v1/transactions?sort_by=description&sort_order=asc").json()
    assert [i["description"] for i in s_desc["items"]] == ["Alpha Dinner", "Beta Coffee", "Gamma Bonus"]

    # Sort by amount desc
    s_amt = client.get("/api/v1/transactions?sort_by=amount&sort_order=desc").json()
    assert [i["amount"] for i in s_amt["items"]] == [2000.00, 1500.00, 500.00]

    # Filter by bank_filter=NONE
    f_bank = client.get("/api/v1/transactions?bank_filter=NONE").json()
    assert len(f_bank["items"]) == 1
    assert f_bank["items"][0]["description"] == "Beta Coffee"

    # Filter by has_splits=YES & split_person_id
    f_split = client.get(f"/api/v1/transactions?has_splits=YES&split_person_id={zara_id}").json()
    assert len(f_split["items"]) == 1
    assert f_split["items"][0]["description"] == "Alpha Dinner"

    # Filter by paid_by=SELF & min_amount=1000 & max_amount=1800
    f_paid = client.get("/api/v1/transactions?paid_by=SELF&min_amount=1000&max_amount=1800").json()
    assert len(f_paid["items"]) == 1
    assert f_paid["items"][0]["description"] == "Alpha Dinner"

    # Filter by date_query
    f_date = client.get("/api/v1/transactions?date_query=2026-11-14").json()
    assert len(f_date["items"]) == 1
    assert f_date["items"][0]["description"] == "Gamma Bonus"


def test_income_paid_by_person_settles_owed_balance(client):
    sbi = client.post(
        "/api/v1/accounts",
        json={"bank_name": "SBI", "account_number": "S100", "current_balance": 5000.00},
    ).json()
    mohan = client.post("/api/v1/persons", json={"name": "Mohan"}).json()

    # 1. Self pays 300 for Movie, Mohan's split is 150 -> Mohan owes me 150
    exp = client.post(
        "/api/v1/transactions",
        json={
            "type": "EXPENSE",
            "amount": 300.00,
            "my_share_amount": 150.00,
            "description": "Movie",
            "transaction_at": "2026-12-01T18:00:00Z",
            "category_id": 6,
            "bank_account_id": sbi["id"],
            "splits": [{"person_id": mohan["id"], "share_amount": 150.00}],
        },
    )
    assert exp.status_code == 201
    assert client.get(f"/api/v1/accounts/{sbi['id']}").json()["current_balance"] == 4700.00
    assert client.get(f"/api/v1/persons/{mohan['id']}/dashboard").json()["summary"]["net_balance"] == 150.00

    # 2. Mohan sends 150 -> add INCOME transaction with paid_by_person_id = Mohan
    inc = client.post(
        "/api/v1/transactions",
        json={
            "type": "INCOME",
            "amount": 150.00,
            "my_share_amount": 150.00,
            "description": "Mohan tickets",
            "transaction_at": "2026-12-02T18:56:00Z",
            "category_id": 6,
            "bank_account_id": sbi["id"],
            "paid_by_person_id": mohan["id"],
            "splits": [],
        },
    )
    assert inc.status_code == 201
    inc_id = inc.json()["id"]

    # Bank receives +150 -> 4850.00
    assert client.get(f"/api/v1/accounts/{sbi['id']}").json()["current_balance"] == 4850.00

    # Mohan's owed balance is now settled (150 - 150 = 0)
    m_dash = client.get(f"/api/v1/persons/{mohan['id']}/dashboard").json()
    assert m_dash["summary"]["total_they_owe_me"] == 150.00
    assert m_dash["summary"]["total_settled_by_them"] == 150.00
    assert m_dash["summary"]["total_i_owe_them"] == 0.00
    assert m_dash["summary"]["net_balance"] == 0.00
    assert m_dash["summary"]["status"] == "SETTLED"

    # INCOME repayment should NOT appear under I_OWES debt filter
    i_owes_res = client.get("/api/v1/transactions?debt_filter=I_OWES").json()
    assert len(i_owes_res["items"]) == 0

    # 3. Soft-delete the INCOME transaction -> bank reverts to 4700 and Mohan owes 150 again
    assert client.delete(f"/api/v1/transactions/{inc_id}").status_code == 204
    assert client.get(f"/api/v1/accounts/{sbi['id']}").json()["current_balance"] == 4700.00
    assert client.get(f"/api/v1/persons/{mohan['id']}/dashboard").json()["summary"]["net_balance"] == 150.00

    # 4. Restore from Unified Bin -> bank returns to 4850 and Mohan is settled again
    assert client.post(f"/api/v1/bin/transaction/{inc_id}/restore").status_code == 200
    assert client.get(f"/api/v1/accounts/{sbi['id']}").json()["current_balance"] == 4850.00
    assert client.get(f"/api/v1/persons/{mohan['id']}/dashboard").json()["summary"]["net_balance"] == 0.00
