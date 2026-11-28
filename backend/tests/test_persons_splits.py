def test_person_crud_and_search(client):
    # Create two persons
    res1 = client.post(
        "/api/v1/persons",
        json={"name": "Alice Johnson", "phone": "1234567890", "email": "alice@example.com"},
    )
    assert res1.status_code == 201
    alice_id = res1.json()["id"]

    res2 = client.post(
        "/api/v1/persons",
        json={"name": "Bob Smith", "phone": "0987654321"},
    )
    assert res2.status_code == 201
    bob_id = res2.json()["id"]

    # Search with query
    search_res = client.get("/api/v1/persons?q=alice")
    assert search_res.status_code == 200
    results = search_res.json()
    assert len(results) == 1
    assert results[0]["person"]["name"] == "Alice Johnson"
    assert results[0]["status"] == "SETTLED"
    assert results[0]["net_balance"] == 0.0

    # Get single person
    get_res = client.get(f"/api/v1/persons/{bob_id}")
    assert get_res.status_code == 200
    assert get_res.json()["name"] == "Bob Smith"

    # Update person
    patch_res = client.patch(f"/api/v1/persons/{bob_id}", json={"notes": "Roommate"})
    assert patch_res.status_code == 200
    assert patch_res.json()["notes"] == "Roommate"

    # Person dashboard initially empty
    dash_res = client.get(f"/api/v1/persons/{alice_id}/dashboard")
    assert dash_res.status_code == 200
    dash_data = dash_res.json()
    assert dash_data["summary"]["net_balance"] == 0.0
    assert dash_data["summary"]["status"] == "SETTLED"
    assert len(dash_data["ledger"]) == 0
