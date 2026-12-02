import os
from pathlib import Path


class Settings:
    APP_NAME: str = "Expense Tracker"
    BASE_DIR: Path = Path(__file__).resolve().parent.parent.parent

    # If /data exists and is writable (HF Space persistent storage), use it
    DEFAULT_DB = (
        Path("/data/expense_tracker.db")
        if Path("/data").exists() and os.access("/data", os.W_OK)
        else BASE_DIR / "expense_tracker.db"
    )
    DB_PATH: Path = Path(os.environ.get("DB_PATH", str(DEFAULT_DB)))

    DEFAULT_META_DB = (
        Path("/data/migration_meta.db")
        if Path("/data").exists() and os.access("/data", os.W_OK)
        else BASE_DIR / "migration_meta.db"
    )
    META_DB_PATH: Path = Path(os.environ.get("META_DB_PATH", str(DEFAULT_META_DB)))

    CORS_ORIGINS: list[str] = [
        "http://localhost:5173",
        "http://localhost:7860",
        "http://127.0.0.1:7860",
        "*",
    ]
    DEFAULT_PAGE_LIMIT: int = 50

    # Frontend dist path for single-service deployment
    FRONTEND_DIST_DIR: Path = Path(
        os.environ.get("FRONTEND_DIST_DIR", str(BASE_DIR.parent / "frontend" / "dist"))
    )


settings = Settings()
