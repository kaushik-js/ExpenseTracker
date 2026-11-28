import sqlite3
from collections.abc import Generator
from pathlib import Path

from app.core.config import settings

SCHEMA_SQL = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS bank_accounts (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    bank_name       TEXT NOT NULL,
    account_number  TEXT NOT NULL,
    account_type    TEXT NOT NULL DEFAULT 'SAVINGS' CHECK (account_type IN ('SAVINGS', 'CHECKING', 'CASH', 'WALLET')),
    current_balance REAL NOT NULL DEFAULT 0.0,
    created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS categories (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
    type        TEXT NOT NULL CHECK (type IN ('EXPENSE', 'INCOME', 'BOTH')),
    icon        TEXT
);

CREATE TABLE IF NOT EXISTS persons (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL COLLATE NOCASE,
    phone       TEXT,
    email       TEXT,
    notes       TEXT,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_persons_name ON persons(name);

CREATE TABLE IF NOT EXISTS transactions (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    type              TEXT NOT NULL CHECK (type IN ('EXPENSE', 'INCOME')),
    amount            REAL NOT NULL CHECK (amount > 0),
    my_share_amount   REAL NOT NULL CHECK (my_share_amount >= 0),
    description       TEXT NOT NULL,
    transaction_at    TEXT NOT NULL,
    category_id       INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
    bank_account_id   INTEGER REFERENCES bank_accounts(id) ON DELETE SET NULL,
    paid_by_person_id INTEGER REFERENCES persons(id) ON DELETE RESTRICT,
    created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_tx_at ON transactions(transaction_at);
CREATE INDEX IF NOT EXISTS idx_tx_type_at ON transactions(type, transaction_at);
CREATE INDEX IF NOT EXISTS idx_tx_category ON transactions(category_id);
CREATE INDEX IF NOT EXISTS idx_tx_paid_by ON transactions(paid_by_person_id);

CREATE TABLE IF NOT EXISTS transaction_splits (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    transaction_id  INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    person_id       INTEGER NOT NULL REFERENCES persons(id) ON DELETE RESTRICT,
    share_amount    REAL NOT NULL CHECK (share_amount > 0),
    UNIQUE(transaction_id, person_id)
);
CREATE INDEX IF NOT EXISTS idx_splits_person ON transaction_splits(person_id);
CREATE INDEX IF NOT EXISTS idx_splits_tx ON transaction_splits(transaction_id);

CREATE TABLE IF NOT EXISTS settlements (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    person_id       INTEGER NOT NULL REFERENCES persons(id) ON DELETE RESTRICT,
    direction       TEXT NOT NULL CHECK (direction IN ('RECEIVED_FROM_PERSON', 'PAID_TO_PERSON')),
    amount          REAL NOT NULL CHECK (amount > 0),
    bank_account_id INTEGER REFERENCES bank_accounts(id) ON DELETE SET NULL,
    settled_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    note            TEXT,
    created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_settlements_person ON settlements(person_id);
CREATE INDEX IF NOT EXISTS idx_settlements_at ON settlements(settled_at);
"""

DEFAULT_CATEGORIES = [
    ("Food", "EXPENSE", "utensils"),
    ("Transport", "EXPENSE", "car"),
    ("Rent", "EXPENSE", "home"),
    ("Utilities", "EXPENSE", "zap"),
    ("Shopping", "EXPENSE", "shopping-bag"),
    ("Entertainment", "EXPENSE", "film"),
    ("Salary", "INCOME", "briefcase"),
    ("Freelance", "INCOME", "laptop"),
    ("Other", "BOTH", "tag"),
]


def get_connection(db_path: Path | None = None) -> sqlite3.Connection:
    target = db_path or settings.DB_PATH
    conn = sqlite3.connect(str(target), timeout=10.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    return conn


def init_db(db_path: Path | None = None) -> None:
    conn = get_connection(db_path)
    try:
        conn.executescript(SCHEMA_SQL)
        conn.executemany(
            "INSERT OR IGNORE INTO categories (name, type, icon) VALUES (?, ?, ?)",
            DEFAULT_CATEGORIES,
        )
        conn.commit()
    finally:
        conn.close()


def get_db() -> Generator[sqlite3.Connection, None, None]:
    conn = get_connection()
    try:
        yield conn
    finally:
        conn.close()
