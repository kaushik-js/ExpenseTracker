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
    account_type    TEXT NOT NULL DEFAULT 'SAVINGS' CHECK (account_type IN ('SAVINGS', 'CHECKING', 'CASH', 'WALLET', 'CREDIT_CARD')),
    current_balance REAL NOT NULL DEFAULT 0.0,
    created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    deleted_at      TEXT DEFAULT NULL
);

CREATE TABLE IF NOT EXISTS categories (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL COLLATE NOCASE,
    type        TEXT NOT NULL CHECK (type IN ('EXPENSE', 'INCOME', 'BOTH')),
    icon        TEXT,
    deleted_at  TEXT DEFAULT NULL
);

CREATE TABLE IF NOT EXISTS persons (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL COLLATE NOCASE,
    phone       TEXT,
    email       TEXT,
    notes       TEXT,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    deleted_at  TEXT DEFAULT NULL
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
    updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    deleted_at        TEXT DEFAULT NULL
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
    created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    deleted_at      TEXT DEFAULT NULL
);
CREATE INDEX IF NOT EXISTS idx_settlements_person ON settlements(person_id);
CREATE INDEX IF NOT EXISTS idx_settlements_at ON settlements(settled_at);

CREATE TABLE IF NOT EXISTS transfers (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    from_account_id INTEGER NOT NULL REFERENCES bank_accounts(id) ON DELETE RESTRICT,
    to_account_id   INTEGER NOT NULL REFERENCES bank_accounts(id) ON DELETE RESTRICT,
    amount          REAL NOT NULL CHECK (amount > 0),
    transfer_at     TEXT NOT NULL,
    notes           TEXT,
    created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    deleted_at      TEXT DEFAULT NULL
);
CREATE INDEX IF NOT EXISTS idx_transfers_from ON transfers(from_account_id);
CREATE INDEX IF NOT EXISTS idx_transfers_to ON transfers(to_account_id);
CREATE INDEX IF NOT EXISTS idx_transfers_at ON transfers(transfer_at);

CREATE TABLE IF NOT EXISTS user_profile (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    name                TEXT NOT NULL DEFAULT 'User',
    email               TEXT DEFAULT '',
    phone               TEXT DEFAULT '',
    currency            TEXT NOT NULL DEFAULT 'INR' CHECK (currency IN ('USD', 'INR')),
    bin_retention_days  INTEGER NOT NULL DEFAULT 7 CHECK (bin_retention_days >= 1 AND bin_retention_days <= 365),
    created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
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


def _table_columns(conn: sqlite3.Connection, table_name: str) -> set[str]:
    cursor = conn.execute(f"PRAGMA table_info({table_name})")
    return {row["name"] for row in cursor.fetchall()}


def _repair_stale_fk_references(conn: sqlite3.Connection) -> None:
    """Rebuilds child tables if a prior SQLite ALTER TABLE RENAME left *_old FK references."""
    def needs_repair(table_name: str) -> bool:
        r = conn.execute(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name=?", (table_name,)
        ).fetchone()
        return bool(r and ("bank_accounts_old" in r["sql"] or "categories_old" in r["sql"] or "transactions_old" in r["sql"]))

    if needs_repair("transactions"):
        conn.execute("PRAGMA foreign_keys = OFF;")
        conn.execute("PRAGMA legacy_alter_table = ON;")
        conn.execute("ALTER TABLE transactions RENAME TO transactions_old;")
        conn.execute(
            """
            CREATE TABLE transactions (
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
                updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
                deleted_at        TEXT DEFAULT NULL
            );
            """
        )
        old_cols = _table_columns(conn, "transactions_old")
        if "deleted_at" in old_cols:
            conn.execute(
                """
                INSERT INTO transactions (id, type, amount, my_share_amount, description, transaction_at, category_id, bank_account_id, paid_by_person_id, created_at, updated_at, deleted_at)
                SELECT id, type, amount, my_share_amount, description, transaction_at, category_id, bank_account_id, paid_by_person_id, created_at, updated_at, deleted_at FROM transactions_old;
                """
            )
        else:
            conn.execute(
                """
                INSERT INTO transactions (id, type, amount, my_share_amount, description, transaction_at, category_id, bank_account_id, paid_by_person_id, created_at, updated_at)
                SELECT id, type, amount, my_share_amount, description, transaction_at, category_id, bank_account_id, paid_by_person_id, created_at, updated_at FROM transactions_old;
                """
            )
        conn.execute("DROP TABLE transactions_old;")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_tx_at ON transactions(transaction_at);")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_tx_type_at ON transactions(type, transaction_at);")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_tx_category ON transactions(category_id);")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_tx_paid_by ON transactions(paid_by_person_id);")
        conn.execute("PRAGMA legacy_alter_table = OFF;")
        conn.execute("PRAGMA foreign_keys = ON;")

    if needs_repair("transaction_splits"):
        conn.execute("PRAGMA foreign_keys = OFF;")
        conn.execute("PRAGMA legacy_alter_table = ON;")
        conn.execute("ALTER TABLE transaction_splits RENAME TO transaction_splits_old;")
        conn.execute(
            """
            CREATE TABLE transaction_splits (
                id              INTEGER PRIMARY KEY AUTOINCREMENT,
                transaction_id  INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
                person_id       INTEGER NOT NULL REFERENCES persons(id) ON DELETE RESTRICT,
                share_amount    REAL NOT NULL CHECK (share_amount > 0),
                UNIQUE(transaction_id, person_id)
            );
            """
        )
        conn.execute(
            """
            INSERT INTO transaction_splits (id, transaction_id, person_id, share_amount)
            SELECT id, transaction_id, person_id, share_amount FROM transaction_splits_old;
            """
        )
        conn.execute("DROP TABLE transaction_splits_old;")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_splits_person ON transaction_splits(person_id);")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_splits_tx ON transaction_splits(transaction_id);")
        conn.execute("PRAGMA legacy_alter_table = OFF;")
        conn.execute("PRAGMA foreign_keys = ON;")

    if needs_repair("settlements"):
        conn.execute("PRAGMA foreign_keys = OFF;")
        conn.execute("PRAGMA legacy_alter_table = ON;")
        conn.execute("ALTER TABLE settlements RENAME TO settlements_old;")
        conn.execute(
            """
            CREATE TABLE settlements (
                id              INTEGER PRIMARY KEY AUTOINCREMENT,
                person_id       INTEGER NOT NULL REFERENCES persons(id) ON DELETE RESTRICT,
                direction       TEXT NOT NULL CHECK (direction IN ('RECEIVED_FROM_PERSON', 'PAID_TO_PERSON')),
                amount          REAL NOT NULL CHECK (amount > 0),
                bank_account_id INTEGER REFERENCES bank_accounts(id) ON DELETE SET NULL,
                settled_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
                note            TEXT,
                created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
                deleted_at      TEXT DEFAULT NULL
            );
            """
        )
        old_cols = _table_columns(conn, "settlements_old")
        if "deleted_at" in old_cols:
            conn.execute(
                """
                INSERT INTO settlements (id, person_id, direction, amount, bank_account_id, settled_at, note, created_at, deleted_at)
                SELECT id, person_id, direction, amount, bank_account_id, settled_at, note, created_at, deleted_at FROM settlements_old;
                """
            )
        else:
            conn.execute(
                """
                INSERT INTO settlements (id, person_id, direction, amount, bank_account_id, settled_at, note, created_at)
                SELECT id, person_id, direction, amount, bank_account_id, settled_at, note, created_at FROM settlements_old;
                """
            )
        conn.execute("DROP TABLE settlements_old;")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_settlements_person ON settlements(person_id);")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_settlements_at ON settlements(settled_at);")
        conn.execute("PRAGMA legacy_alter_table = OFF;")
        conn.execute("PRAGMA foreign_keys = ON;")

    if needs_repair("transfers"):
        conn.execute("PRAGMA foreign_keys = OFF;")
        conn.execute("PRAGMA legacy_alter_table = ON;")
        conn.execute("ALTER TABLE transfers RENAME TO transfers_old;")
        conn.execute(
            """
            CREATE TABLE transfers (
                id              INTEGER PRIMARY KEY AUTOINCREMENT,
                from_account_id INTEGER NOT NULL REFERENCES bank_accounts(id) ON DELETE RESTRICT,
                to_account_id   INTEGER NOT NULL REFERENCES bank_accounts(id) ON DELETE RESTRICT,
                amount          REAL NOT NULL CHECK (amount > 0),
                transfer_at     TEXT NOT NULL,
                notes           TEXT,
                created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
                deleted_at      TEXT DEFAULT NULL
            );
            """
        )
        old_cols = _table_columns(conn, "transfers_old")
        if "deleted_at" in old_cols:
            conn.execute(
                """
                INSERT INTO transfers (id, from_account_id, to_account_id, amount, transfer_at, notes, created_at, deleted_at)
                SELECT id, from_account_id, to_account_id, amount, transfer_at, notes, created_at, deleted_at FROM transfers_old;
                """
            )
        else:
            conn.execute(
                """
                INSERT INTO transfers (id, from_account_id, to_account_id, amount, transfer_at, notes, created_at)
                SELECT id, from_account_id, to_account_id, amount, transfer_at, notes, created_at FROM transfers_old;
                """
            )
        conn.execute("DROP TABLE transfers_old;")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_transfers_from ON transfers(from_account_id);")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_transfers_to ON transfers(to_account_id);")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_transfers_at ON transfers(transfer_at);")
        conn.execute("PRAGMA legacy_alter_table = OFF;")
        conn.execute("PRAGMA foreign_keys = ON;")


def _migrate_schema_if_needed(conn: sqlite3.Connection) -> None:
    # 1. Check if bank_accounts table exists and lacks CREDIT_CARD constraint
    cursor = conn.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='bank_accounts'")
    row = cursor.fetchone()
    if row and "CREDIT_CARD" not in row["sql"]:
        conn.execute("PRAGMA foreign_keys = OFF;")
        conn.execute("PRAGMA legacy_alter_table = ON;")
        conn.execute("ALTER TABLE bank_accounts RENAME TO bank_accounts_old;")
        conn.execute(
            """
            CREATE TABLE bank_accounts (
                id              INTEGER PRIMARY KEY AUTOINCREMENT,
                bank_name       TEXT NOT NULL,
                account_number  TEXT NOT NULL,
                account_type    TEXT NOT NULL DEFAULT 'SAVINGS' CHECK (account_type IN ('SAVINGS', 'CHECKING', 'CASH', 'WALLET', 'CREDIT_CARD')),
                current_balance REAL NOT NULL DEFAULT 0.0,
                created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
                updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
                deleted_at      TEXT DEFAULT NULL
            );
            """
        )
        conn.execute(
            """
            INSERT INTO bank_accounts (id, bank_name, account_number, account_type, current_balance, created_at, updated_at)
            SELECT id, bank_name, account_number, account_type, current_balance, created_at, updated_at FROM bank_accounts_old;
            """
        )
        conn.execute("DROP TABLE bank_accounts_old;")
        conn.execute("PRAGMA legacy_alter_table = OFF;")
        conn.execute("PRAGMA foreign_keys = ON;")

    # 2. Check if transfers table exists
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS transfers (
            id              INTEGER PRIMARY KEY AUTOINCREMENT,
            from_account_id INTEGER NOT NULL REFERENCES bank_accounts(id) ON DELETE RESTRICT,
            to_account_id   INTEGER NOT NULL REFERENCES bank_accounts(id) ON DELETE RESTRICT,
            amount          REAL NOT NULL CHECK (amount > 0),
            transfer_at     TEXT NOT NULL,
            notes           TEXT,
            created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
            deleted_at      TEXT DEFAULT NULL
        );
        """
    )
    conn.execute("CREATE INDEX IF NOT EXISTS idx_transfers_from ON transfers(from_account_id);")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_transfers_to ON transfers(to_account_id);")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_transfers_at ON transfers(transfer_at);")

    # 3. Check if user_profile table exists and add bin_retention_days if missing
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS user_profile (
            id                  INTEGER PRIMARY KEY AUTOINCREMENT,
            name                TEXT NOT NULL DEFAULT 'User',
            email               TEXT DEFAULT '',
            phone               TEXT DEFAULT '',
            currency            TEXT NOT NULL DEFAULT 'INR' CHECK (currency IN ('USD', 'INR')),
            bin_retention_days  INTEGER NOT NULL DEFAULT 7 CHECK (bin_retention_days >= 1 AND bin_retention_days <= 365),
            created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
            updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
        );
        """
    )
    profile_cols = _table_columns(conn, "user_profile")
    if "bin_retention_days" not in profile_cols:
        conn.execute(
            "ALTER TABLE user_profile ADD COLUMN bin_retention_days INTEGER NOT NULL DEFAULT 7;"
        )

    conn.execute(
        """
        INSERT OR IGNORE INTO user_profile (id, name, email, phone, currency, bin_retention_days)
        VALUES (1, 'User', '', '', 'INR', 7)
        """
    )

    # 4. Migrate categories to remove table-level UNIQUE on name so soft-deleted categories don't block reuse
    cat_cursor = conn.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='categories'")
    cat_row = cat_cursor.fetchone()
    if cat_row and "UNIQUE" in cat_row["sql"].upper():
        conn.execute("PRAGMA foreign_keys = OFF;")
        conn.execute("PRAGMA legacy_alter_table = ON;")
        conn.execute("ALTER TABLE categories RENAME TO categories_old;")
        conn.execute(
            """
            CREATE TABLE categories (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                name        TEXT NOT NULL COLLATE NOCASE,
                type        TEXT NOT NULL CHECK (type IN ('EXPENSE', 'INCOME', 'BOTH')),
                icon        TEXT,
                deleted_at  TEXT DEFAULT NULL
            );
            """
        )
        old_cols = _table_columns(conn, "categories_old")
        if "deleted_at" in old_cols:
            conn.execute(
                "INSERT INTO categories (id, name, type, icon, deleted_at) SELECT id, name, type, icon, deleted_at FROM categories_old;"
            )
        else:
            conn.execute(
                "INSERT INTO categories (id, name, type, icon) SELECT id, name, type, icon FROM categories_old;"
            )
        conn.execute("DROP TABLE categories_old;")
        conn.execute("PRAGMA legacy_alter_table = OFF;")
        conn.execute("PRAGMA foreign_keys = ON;")

    # 5. Ensure deleted_at column exists on all deletable tables BEFORE partial index creation
    for tbl in ("bank_accounts", "categories", "persons", "transactions", "settlements", "transfers"):
        cols = _table_columns(conn, tbl)
        if "deleted_at" not in cols:
            conn.execute(f"ALTER TABLE {tbl} ADD COLUMN deleted_at TEXT DEFAULT NULL;")

    conn.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_active_name ON categories(name) WHERE deleted_at IS NULL;"
    )

    # 6. Repair any stale *_old FK references left behind by earlier migrations
    _repair_stale_fk_references(conn)


def init_db(db_path: Path | None = None) -> None:
    conn = get_connection(db_path)
    try:
        conn.executescript(SCHEMA_SQL)
        _migrate_schema_if_needed(conn)
        conn.executemany(
            "INSERT OR IGNORE INTO categories (name, type, icon) VALUES (?, ?, ?)",
            DEFAULT_CATEGORIES,
        )
        conn.execute(
            """
            INSERT OR IGNORE INTO user_profile (id, name, email, phone, currency, bin_retention_days)
            VALUES (1, 'User', '', '', 'INR', 7)
            """
        )
        conn.commit()
    finally:
        conn.close()

    # Auto-purge expired items from the unified bin on startup
    from app.services.bin_service import BinService

    purge_conn = get_connection(db_path)
    try:
        BinService.purge_expired(purge_conn)
    finally:
        purge_conn.close()


def get_db() -> Generator[sqlite3.Connection, None, None]:
    conn = get_connection()
    try:
        yield conn
    finally:
        conn.close()


SYNC_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS migration_meta (
    key         TEXT PRIMARY KEY,
    value       TEXT NOT NULL,
    updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS sync_channels (
    channel_id        TEXT PRIMARY KEY,
    version           INTEGER NOT NULL DEFAULT 1,
    ciphertext_b64    TEXT NOT NULL,
    iv_b64            TEXT NOT NULL,
    owner_token_hash  TEXT NOT NULL,
    updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
"""


def get_sync_connection(db_path: Path | None = None) -> sqlite3.Connection:
    target = db_path or settings.SYNC_DB_PATH
    target.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(target), timeout=10.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL;")
    return conn


def init_sync_db(db_path: Path | None = None) -> None:
    conn = get_sync_connection(db_path)
    try:
        conn.executescript(SYNC_SCHEMA_SQL)
        conn.commit()
    finally:
        conn.close()


def get_sync_db() -> Generator[sqlite3.Connection, None, None]:
    conn = get_sync_connection()
    try:
        yield conn
    finally:
        conn.close()
