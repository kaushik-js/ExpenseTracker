def test_transfers_and_credit_card(client):
    # 1. Create a Savings Bank Account with balance 10000
    res_sav = client.post(
        "/api/v1/accounts",
        json={
            "bank_name": "Chase Checking",
            "account_number": "CHASE-111",
            "account_type": "CHECKING",
            "current_balance": 10000.00,
        },
    )
    assert res_sav.status_code == 201
    sav_id = res_sav.json()["id"]

    # 2. Create a Credit Card Account Profile with balance 2500 (representing debt or dues)
    res_cc = client.post(
        "/api/v1/accounts",
        json={
            "bank_name": "Amex Gold Card",
            "account_number": "AMEX-4321",
            "account_type": "CREDIT_CARD",
            "current_balance": -2500.00,
        },
    )
    assert res_cc.status_code == 201
    assert res_cc.json()["account_type"] == "CREDIT_CARD"
    cc_id = res_cc.json()["id"]

    # 3. Transfer from Checking to Credit Card (paying 2500 bill)
    transfer_res = client.post(
        "/api/v1/transfers",
        json={
            "from_account_id": sav_id,
            "to_account_id": cc_id,
            "amount": 2500.00,
            "transfer_at": "2026-11-28T10:30:00Z",
            "notes": "Amex Bill Payment",
        },
    )
    assert transfer_res.status_code == 201
    transfer_id = transfer_res.json()["id"]
    assert transfer_res.json()["from_account_name"] == "Chase Checking"
    assert transfer_res.json()["to_account_name"] == "Amex Gold Card"

    # Checking account debited: 10000 - 2500 = 7500
    sav_check = client.get(f"/api/v1/accounts/{sav_id}").json()
    assert sav_check["current_balance"] == 7500.00

    # Credit Card account credited: -2500 + 2500 = 0.00
    cc_check = client.get(f"/api/v1/accounts/{cc_id}").json()
    assert cc_check["current_balance"] == 0.00

    # 4. List transfers
    list_res = client.get("/api/v1/transfers")
    assert list_res.status_code == 200
    assert len(list_res.json()) == 1

    # 5. Delete transfer reverses balance effects
    del_res = client.delete(f"/api/v1/transfers/{transfer_id}")
    assert del_res.status_code == 204

    sav_check2 = client.get(f"/api/v1/accounts/{sav_id}").json()
    assert sav_check2["current_balance"] == 10000.00

    cc_check2 = client.get(f"/api/v1/accounts/{cc_id}").json()
    assert cc_check2["current_balance"] == -2500.00
