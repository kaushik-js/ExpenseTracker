def test_user_profile_crud(client):
    # 1. Get default profile
    res = client.get("/api/v1/profile")
    assert res.status_code == 200
    data = res.json()
    assert data["name"] == "User"
    assert data["currency"] in ["INR", "USD"]
    assert data["currency_symbol"] in ["₹", "$"]

    # 2. Update profile to Kaushik Joshi with USD ($)
    patch_res = client.patch(
        "/api/v1/profile",
        json={
            "name": "Kaushik Joshi",
            "email": "joshikaushik25@gmail.com",
            "phone": "+91 9876543210",
            "currency": "USD",
        },
    )
    assert patch_res.status_code == 200
    p = patch_res.json()
    assert p["name"] == "Kaushik Joshi"
    assert p["email"] == "joshikaushik25@gmail.com"
    assert p["currency"] == "USD"
    assert p["currency_symbol"] == "$"

    # 3. Update currency to INR (₹)
    patch_inr = client.patch("/api/v1/profile", json={"currency": "INR"})
    assert patch_inr.status_code == 200
    assert patch_inr.json()["currency"] == "INR"
    assert patch_inr.json()["currency_symbol"] == "₹"

    # 4. Invalid currency returns 422
    invalid_res = client.patch("/api/v1/profile", json={"currency": "INVALID"})
    assert invalid_res.status_code == 422


def test_delete_user_account_resets_all_data(client):
    # Setup custom profile, account, person, custom category, transaction
    client.patch(
        "/api/v1/profile",
        json={"name": "Kaushik", "email": "k@example.com", "currency": "USD", "bin_retention_days": 14},
    )
    acc = client.post(
        "/api/v1/accounts",
        json={"bank_name": "Chase", "account_number": "C123", "current_balance": 2000.0},
    ).json()
    person = client.post("/api/v1/persons", json={"name": "Alex"}).json()
    client.post(
        "/api/v1/transactions",
        json={
            "type": "EXPENSE",
            "amount": 100.0,
            "my_share_amount": 50.0,
            "description": "Coffee",
            "transaction_at": "2026-12-02T10:00:00Z",
            "category_id": 1,
            "bank_account_id": acc["id"],
            "splits": [{"person_id": person["id"], "share_amount": 50.0}],
        },
    )

    # Delete account
    del_res = client.delete("/api/v1/profile")
    assert del_res.status_code == 200
    assert del_res.json()["status"] == "deleted"

    # Verify profile reset to defaults
    prof = client.get("/api/v1/profile").json()
    assert prof["name"] == "User"
    assert prof["email"] == ""
    assert prof["currency"] == "INR"
    assert prof["currency_symbol"] == "₹"
    assert prof["bin_retention_days"] == 7

    # Verify all entities cleared and default categories re-seeded
    assert client.get("/api/v1/accounts").json()["items"] == []
    assert client.get("/api/v1/persons").json() == []
    assert client.get("/api/v1/transactions").json()["items"] == []
    assert client.get("/api/v1/bin").json()["items"] == []
    assert len(client.get("/api/v1/categories").json()) >= 9
