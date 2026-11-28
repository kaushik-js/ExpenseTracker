def test_health_check(client):
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok"}


def test_spa_serves_html(client):
    # Route that is not an API route should serve index.html
    res = client.get("/transactions")
    assert res.status_code == 200
    # Should serve HTML
    assert "text/html" in res.headers.get("content-type", "")
