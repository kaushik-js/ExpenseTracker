from pathlib import Path


class Settings:
    APP_NAME: str = "Expense Tracker API"
    BASE_DIR: Path = Path(__file__).resolve().parent.parent.parent
    DB_PATH: Path = BASE_DIR / "expense_tracker.db"
    CORS_ORIGINS: list[str] = ["http://localhost:5173"]
    DEFAULT_PAGE_LIMIT: int = 50


settings = Settings()
