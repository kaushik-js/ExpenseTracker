export const SCHEMA_SQL = `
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
`

export const DEFAULT_CATEGORIES = [
  ['Food', 'EXPENSE', 'utensils'],
  ['Transport', 'EXPENSE', 'car'],
  ['Rent', 'EXPENSE', 'home'],
  ['Utilities', 'EXPENSE', 'zap'],
  ['Shopping', 'EXPENSE', 'shopping-bag'],
  ['Entertainment', 'EXPENSE', 'film'],
  ['Salary', 'INCOME', 'briefcase'],
  ['Freelance', 'INCOME', 'laptop'],
  ['Other', 'BOTH', 'tag'],
]

export const REQUIRED_BACKUP_TABLES = ['bank_accounts', 'categories', 'persons', 'transactions', 'settlements']

function tableColumns(conn, tableName) {
  return new Set(conn.all(`PRAGMA table_info(${tableName})`).map((r) => r.name))
}

function repairStaleFkReferences(conn) {
  const needsRepair = (tableName) => {
    const r = conn.get("SELECT sql FROM sqlite_master WHERE type='table' AND name=?", [tableName])
    return Boolean(
      r &&
        r.sql &&
        (r.sql.includes('bank_accounts_old') ||
          r.sql.includes('categories_old') ||
          r.sql.includes('transactions_old'))
    )
  }

  if (needsRepair('transactions')) {
    conn.execScript('PRAGMA foreign_keys = OFF; PRAGMA legacy_alter_table = ON; ALTER TABLE transactions RENAME TO transactions_old;')
    conn.execScript(`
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
    `)
    const oldCols = tableColumns(conn, 'transactions_old')
    if (oldCols.has('deleted_at')) {
      conn.execScript(`
        INSERT INTO transactions (id, type, amount, my_share_amount, description, transaction_at, category_id, bank_account_id, paid_by_person_id, created_at, updated_at, deleted_at)
        SELECT id, type, amount, my_share_amount, description, transaction_at, category_id, bank_account_id, paid_by_person_id, created_at, updated_at, deleted_at FROM transactions_old;
      `)
    } else {
      conn.execScript(`
        INSERT INTO transactions (id, type, amount, my_share_amount, description, transaction_at, category_id, bank_account_id, paid_by_person_id, created_at, updated_at)
        SELECT id, type, amount, my_share_amount, description, transaction_at, category_id, bank_account_id, paid_by_person_id, created_at, updated_at FROM transactions_old;
      `)
    }
    conn.execScript(`
      DROP TABLE transactions_old;
      CREATE INDEX IF NOT EXISTS idx_tx_at ON transactions(transaction_at);
      CREATE INDEX IF NOT EXISTS idx_tx_type_at ON transactions(type, transaction_at);
      CREATE INDEX IF NOT EXISTS idx_tx_category ON transactions(category_id);
      CREATE INDEX IF NOT EXISTS idx_tx_paid_by ON transactions(paid_by_person_id);
      PRAGMA legacy_alter_table = OFF;
      PRAGMA foreign_keys = ON;
    `)
  }

  if (needsRepair('transaction_splits')) {
    conn.execScript(`
      PRAGMA foreign_keys = OFF;
      PRAGMA legacy_alter_table = ON;
      ALTER TABLE transaction_splits RENAME TO transaction_splits_old;
      CREATE TABLE transaction_splits (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        transaction_id  INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
        person_id       INTEGER NOT NULL REFERENCES persons(id) ON DELETE RESTRICT,
        share_amount    REAL NOT NULL CHECK (share_amount > 0),
        UNIQUE(transaction_id, person_id)
      );
      INSERT INTO transaction_splits (id, transaction_id, person_id, share_amount)
      SELECT id, transaction_id, person_id, share_amount FROM transaction_splits_old;
      DROP TABLE transaction_splits_old;
      CREATE INDEX IF NOT EXISTS idx_splits_person ON transaction_splits(person_id);
      CREATE INDEX IF NOT EXISTS idx_splits_tx ON transaction_splits(transaction_id);
      PRAGMA legacy_alter_table = OFF;
      PRAGMA foreign_keys = ON;
    `)
  }

  if (needsRepair('settlements')) {
    conn.execScript('PRAGMA foreign_keys = OFF; PRAGMA legacy_alter_table = ON; ALTER TABLE settlements RENAME TO settlements_old;')
    conn.execScript(`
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
    `)
    const oldCols = tableColumns(conn, 'settlements_old')
    if (oldCols.has('deleted_at')) {
      conn.execScript(`
        INSERT INTO settlements (id, person_id, direction, amount, bank_account_id, settled_at, note, created_at, deleted_at)
        SELECT id, person_id, direction, amount, bank_account_id, settled_at, note, created_at, deleted_at FROM settlements_old;
      `)
    } else {
      conn.execScript(`
        INSERT INTO settlements (id, person_id, direction, amount, bank_account_id, settled_at, note, created_at)
        SELECT id, person_id, direction, amount, bank_account_id, settled_at, note, created_at FROM settlements_old;
      `)
    }
    conn.execScript(`
      DROP TABLE settlements_old;
      CREATE INDEX IF NOT EXISTS idx_settlements_person ON settlements(person_id);
      CREATE INDEX IF NOT EXISTS idx_settlements_at ON settlements(settled_at);
      PRAGMA legacy_alter_table = OFF;
      PRAGMA foreign_keys = ON;
    `)
  }

  if (needsRepair('transfers')) {
    conn.execScript('PRAGMA foreign_keys = OFF; PRAGMA legacy_alter_table = ON; ALTER TABLE transfers RENAME TO transfers_old;')
    conn.execScript(`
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
    `)
    const oldCols = tableColumns(conn, 'transfers_old')
    if (oldCols.has('deleted_at')) {
      conn.execScript(`
        INSERT INTO transfers (id, from_account_id, to_account_id, amount, transfer_at, notes, created_at, deleted_at)
        SELECT id, from_account_id, to_account_id, amount, transfer_at, notes, created_at, deleted_at FROM transfers_old;
      `)
    } else {
      conn.execScript(`
        INSERT INTO transfers (id, from_account_id, to_account_id, amount, transfer_at, notes, created_at)
        SELECT id, from_account_id, to_account_id, amount, transfer_at, notes, created_at FROM transfers_old;
      `)
    }
    conn.execScript(`
      DROP TABLE transfers_old;
      CREATE INDEX IF NOT EXISTS idx_transfers_from ON transfers(from_account_id);
      CREATE INDEX IF NOT EXISTS idx_transfers_to ON transfers(to_account_id);
      CREATE INDEX IF NOT EXISTS idx_transfers_at ON transfers(transfer_at);
      PRAGMA legacy_alter_table = OFF;
      PRAGMA foreign_keys = ON;
    `)
  }
}

export function migrateSchemaIfNeeded(conn) {
  const bankRow = conn.get("SELECT sql FROM sqlite_master WHERE type='table' AND name='bank_accounts'")
  if (bankRow && bankRow.sql && !bankRow.sql.includes('CREDIT_CARD')) {
    conn.execScript(`
      PRAGMA foreign_keys = OFF;
      PRAGMA legacy_alter_table = ON;
      ALTER TABLE bank_accounts RENAME TO bank_accounts_old;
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
      INSERT INTO bank_accounts (id, bank_name, account_number, account_type, current_balance, created_at, updated_at)
      SELECT id, bank_name, account_number, account_type, current_balance, created_at, updated_at FROM bank_accounts_old;
      DROP TABLE bank_accounts_old;
      PRAGMA legacy_alter_table = OFF;
      PRAGMA foreign_keys = ON;
    `)
  }

  conn.execScript(`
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
  `)

  const profileCols = tableColumns(conn, 'user_profile')
  if (!profileCols.has('bin_retention_days')) {
    conn.execScript('ALTER TABLE user_profile ADD COLUMN bin_retention_days INTEGER NOT NULL DEFAULT 7;')
  }

  conn.run(
    "INSERT OR IGNORE INTO user_profile (id, name, email, phone, currency, bin_retention_days) VALUES (1, 'User', '', '', 'INR', 7)"
  )

  const catRow = conn.get("SELECT sql FROM sqlite_master WHERE type='table' AND name='categories'")
  if (catRow && catRow.sql && catRow.sql.toUpperCase().includes('UNIQUE')) {
    conn.execScript(`
      PRAGMA foreign_keys = OFF;
      PRAGMA legacy_alter_table = ON;
      ALTER TABLE categories RENAME TO categories_old;
      CREATE TABLE categories (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        name        TEXT NOT NULL COLLATE NOCASE,
        type        TEXT NOT NULL CHECK (type IN ('EXPENSE', 'INCOME', 'BOTH')),
        icon        TEXT,
        deleted_at  TEXT DEFAULT NULL
      );
    `)
    const oldCols = tableColumns(conn, 'categories_old')
    if (oldCols.has('deleted_at')) {
      conn.execScript(
        'INSERT INTO categories (id, name, type, icon, deleted_at) SELECT id, name, type, icon, deleted_at FROM categories_old;'
      )
    } else {
      conn.execScript(
        'INSERT INTO categories (id, name, type, icon) SELECT id, name, type, icon FROM categories_old;'
      )
    }
    conn.execScript(`
      DROP TABLE categories_old;
      PRAGMA legacy_alter_table = OFF;
      PRAGMA foreign_keys = ON;
    `)
  }

  for (const tbl of ['bank_accounts', 'categories', 'persons', 'transactions', 'settlements', 'transfers']) {
    const cols = tableColumns(conn, tbl)
    if (!cols.has('deleted_at')) {
      conn.execScript(`ALTER TABLE ${tbl} ADD COLUMN deleted_at TEXT DEFAULT NULL;`)
    }
  }

  conn.execScript(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_active_name ON categories(name) WHERE deleted_at IS NULL;'
  )

  repairStaleFkReferences(conn)
}

export function initializeDatabaseSchema(conn, { seedDefaults = true } = {}) {
  conn.execScript(SCHEMA_SQL)
  migrateSchemaIfNeeded(conn)
  if (seedDefaults) {
    for (const [name, type, icon] of DEFAULT_CATEGORIES) {
      conn.run('INSERT OR IGNORE INTO categories (name, type, icon) VALUES (?, ?, ?)', [name, type, icon])
    }
  }
  conn.run(
    "INSERT OR IGNORE INTO user_profile (id, name, email, phone, currency, bin_retention_days) VALUES (1, 'User', '', '', 'INR', 7)"
  )
}
