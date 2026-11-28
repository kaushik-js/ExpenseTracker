import io


def test_backup_and_restore(client):
    # 1. Add some data
    client.post("/api/v1/persons", json={"name": "George Backup"})

    # 2. Download backup snapshot
    download_res = client.get("/api/v1/backup/download")
    assert download_res.status_code == 200
    backup_bytes = download_res.content
    assert len(backup_bytes) > 0

    # 3. Add more data after backup
    p2 = client.post("/api/v1/persons", json={"name": "Henry PostBackup"})
    assert p2.status_code == 201

    persons_now = client.get("/api/v1/persons").json()
    assert any(p["person"]["name"] == "Henry PostBackup" for p in persons_now)

    # 4. Restore the downloaded backup
    file_payload = {"file": ("backup_test.db", io.BytesIO(backup_bytes), "application/vnd.sqlite3")}
    restore_res = client.post("/api/v1/backup/restore", files=file_payload)
    assert restore_res.status_code == 200
    assert restore_res.json()["status"] == "success"

    # 5. Verify Henry PostBackup is no longer present, but George Backup is
    persons_restored = client.get("/api/v1/persons").json()
    assert any(p["person"]["name"] == "George Backup" for p in persons_restored)
    assert not any(p["person"]["name"] == "Henry PostBackup" for p in persons_restored)


def test_restore_invalid_file(client):
    # Upload non-db file
    file_payload = {"file": ("fake.txt", io.BytesIO(b"not a db"), "text/plain")}
    restore_res = client.post("/api/v1/backup/restore", files=file_payload)
    assert restore_res.status_code == 400
    assert "must be a SQLite database" in restore_res.json()["error"]["message"]
