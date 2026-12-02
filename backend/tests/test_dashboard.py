def test_dashboard_analytics_and_filters(client):
    # Setup bank account, person, and transactions across dates, types, and splits
    acc_id = client.post(
        "/api/v1/accounts",
        json={"bank_name": "Main Bank", "account_number": "MB1", "current_balance": 10000.00},
    ).json()["id"]
    p_res = client.post("/api/v1/persons", json={"name": "Frank"})
    frank_id = p_res.json()["id"]

    # 1. Income: Salary
    client.post(
        "/api/v1/transactions",
        json={
            "type": "INCOME",
            "amount": 50000.00,
            "my_share_amount": 50000.00,
            "description": "November Salary",
            "transaction_at": "2026-11-01T10:00:00Z",
            "category_id": 7,  # Salary
            "bank_account_id": acc_id,
        },
    )

    # 2. Expense: Food
    client.post(
        "/api/v1/transactions",
        json={
            "type": "EXPENSE",
            "amount": 1200.00,
            "my_share_amount": 600.00,
            "description": "Dinner",
            "transaction_at": "2026-11-15T19:00:00Z",
            "category_id": 1,  # Food
            "bank_account_id": acc_id,
            "splits": [{"person_id": frank_id, "share_amount": 600.00}],
        },
    )

    # 3. Expense: Shopping
    client.post(
        "/api/v1/transactions",
        json={
            "type": "EXPENSE",
            "amount": 3000.00,
            "my_share_amount": 3000.00,
            "description": "Winter Jacket",
            "transaction_at": "2026-11-20T15:00:00Z",
            "category_id": 5,  # Shopping
            "bank_account_id": acc_id,
        },
    )

    # Fetch main dashboard
    dash_res = client.get("/api/v1/dashboard?granularity=monthly")
    assert dash_res.status_code == 200
    data = dash_res.json()

    kpis = data["kpis"]
    assert kpis["total_income"] == 50000.00
    assert kpis["total_expense"] == 4200.00  # 1200 + 3000
    assert kpis["net_cashflow"] == 45800.00
    assert kpis["total_owes_by_others"] == 600.00

    # Verify time series
    assert len(data["time_series"]) >= 1
    assert data["time_series"][0]["period"] == "2026-11"
    assert data["time_series"][0]["income"] == 50000.00
    assert data["time_series"][0]["expense"] == 4200.00

    # Verify category breakdown
    cats = data["category_breakdown"]
    assert len(cats) == 2
    # Shopping is 3000 (71.43%), Food is 1200 (28.57%)
    assert cats[0]["category_name"] == "Shopping"
    assert cats[0]["total"] == 3000.00

    # Filter by category Food (category_id = 1)
    dash_food = client.get("/api/v1/dashboard?category_id=1").json()
    assert dash_food["kpis"]["total_expense"] == 1200.00
    assert dash_food["kpis"]["total_income"] == 0.0

    # Filter by debt_filter = OWES_BY
    dash_owes = client.get("/api/v1/dashboard?debt_filter=OWES_BY").json()
    assert len(dash_owes["recent_transactions"]) == 1
    assert dash_owes["recent_transactions"][0]["description"] == "Dinner"

    # Filter by person_id = frank_id
    dash_frank = client.get(f"/api/v1/dashboard?person_id={frank_id}").json()
    assert dash_frank["kpis"]["total_income"] == 0.0
    assert dash_frank["kpis"]["total_expense"] == 1200.00
    assert dash_frank["kpis"]["total_owes_by_others"] == 600.00
    assert dash_frank["kpis"]["total_i_owe_others"] == 0.0
    assert dash_frank["kpis"]["total_my_share"] == 600.00
    assert dash_frank["kpis"]["total_split_share"] == 600.00
    assert len(dash_frank["account_breakdown"]) == 1
    assert len(dash_frank["recent_transactions"]) == 1
    assert dash_frank["recent_transactions"][0]["description"] == "Dinner"

    # Filter dashboard by description search (q=Jacket)
    dash_q = client.get("/api/v1/dashboard?q=Jacket").json()
    assert dash_q["kpis"]["total_expense"] == 3000.00
    assert dash_q["category_breakdown"][0]["category_name"] == "Shopping"
