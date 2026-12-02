import os
import tempfile
import pytest
from fastapi.testclient import TestClient

from app.core.database import get_connection, get_db, get_sync_connection, get_sync_db, init_db, init_sync_db
from app.main import app


@pytest.fixture
def test_db():
    fd, path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    init_db(path)

    yield path

    if os.path.exists(path):
        try:
            os.remove(path)
        except OSError:
            pass


@pytest.fixture
def test_sync_db():
    fd, path = tempfile.mkstemp(suffix="_sync.db")
    os.close(fd)
    from pathlib import Path

    init_sync_db(Path(path))

    yield Path(path)

    if os.path.exists(path):
        try:
            os.remove(path)
        except OSError:
            pass


@pytest.fixture
def client(test_db, test_sync_db):
    def override_get_db():
        conn = get_connection(test_db)
        try:
            yield conn
        finally:
            conn.close()

    def override_get_sync_db():
        conn = get_sync_connection(test_sync_db)
        try:
            yield conn
        finally:
            conn.close()

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_sync_db] = override_get_sync_db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()
