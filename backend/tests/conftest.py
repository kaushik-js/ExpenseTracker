import os
import tempfile
import pytest
from fastapi.testclient import TestClient

from app.core.database import get_connection, get_db, get_meta_connection, get_meta_db, init_db, init_meta_db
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
def test_meta_db():
    fd, path = tempfile.mkstemp(suffix="_meta.db")
    os.close(fd)
    from pathlib import Path

    init_meta_db(Path(path))

    yield Path(path)

    if os.path.exists(path):
        try:
            os.remove(path)
        except OSError:
            pass


@pytest.fixture
def client(test_db, test_meta_db):
    def override_get_db():
        conn = get_connection(test_db)
        try:
            yield conn
        finally:
            conn.close()

    def override_get_meta_db():
        conn = get_meta_connection(test_meta_db)
        try:
            yield conn
        finally:
            conn.close()

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_meta_db] = override_get_meta_db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()
