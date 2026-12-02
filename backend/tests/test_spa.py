from pathlib import Path

from app.core.config import settings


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


def test_spa_serves_wasm_asset_with_correct_mime(client):
    assets_dir = Path(settings.FRONTEND_DIST_DIR) / "assets"
    wasm_files = list(assets_dir.glob("*.wasm"))
    assert len(wasm_files) >= 1
    res = client.get(f"/assets/{wasm_files[0].name}")
    assert res.status_code == 200
    assert "wasm" in res.headers.get("content-type", "").lower()
