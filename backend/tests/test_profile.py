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
