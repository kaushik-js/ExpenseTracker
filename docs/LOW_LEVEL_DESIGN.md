# Low-Level Design (LLD): Expense Tracker Web Application

**Tech Stack:** React.js (Vite) · Python 3.11+ · FastAPI · Pydantic v2 · SQLite3 · Uvicorn

---

## 1. System Architecture & Design Principles

The application uses a **decoupled client-server architecture**: a **React.js** single-page application (SPA) communicating over HTTP/JSON with a **3-tier FastAPI + SQLite3** backend.

```mermaid
flowchart TD
    Client["React.js SPA (Vite + React Router)"] -->|"HTTP / JSON (CORS)"| Routers["API Routers (FastAPI)"]
    Routers -->|"Validated Pydantic DTOs"| Services["Service Layer (Business Logic)"]
    Services -->|"Atomic Unit of Work"| Repos["Repository Layer (SQLite3 DAO)"]
    Repos -->|"sqlite3 + WAL Mode"| DB[("expense_tracker.db")]
```

### Key Architectural Decisions

| Area | Decision | Rationale |
| :--- | :--- | :--- |
| **Frontend** | React.js SPA (`frontend/`) consuming FastAPI `/api/v1` endpoints. | Clean separation of concerns; FastAPI enables `CORSMiddleware` for local dev and can serve the built `dist/` bundle in production. |
| **Monetary Storage** | Store all amounts as `REAL` (floating-point) in SQLite, rounded to 2 decimal places (`round(val, 2)` in Python / `ROUND(..., 2)` in SQL queries). | Matches user preference for direct decimal values (e.g., `150.50`) without minor-unit conversion; rounding guards against binary float drift in aggregations. |
| **Timestamps** | Store dates as ISO-8601 UTC strings (`YYYY-MM-DDTHH:MM:SSZ`). | SQLite `strftime()` works natively on ISO-8601 strings for `daily`, `monthly`, and `yearly` dashboard aggregations. |
| **SQLite Concurrency** | Enable `PRAGMA journal_mode=WAL;` and `PRAGMA foreign_keys=ON;` on connection. | Allows concurrent reads during writes and enforces referential integrity across transactions, splits, and settlements. |
| **Settlements Model** | Append-only `settlements` ledger capped at the current owing amount (`0 < amount <= abs(net_balance)`). | Supports both full ("Mark as Settled") and partial ("Custom Amount") settlements while preventing overpayments that flip debt direction. |

---

## 2. Project Directory Structure

```text
ExpenseTracker/
├── backend/
│   ├── app.py                  # FastAPI entry point, CORS middleware, lifespan
│   ├── requirements.txt
│   ├── app/
│   │   ├── core/
│   │   │   ├── config.py       # Settings (DB path, CORS origins, pagination)
│   │   │   ├── database.py     # SQLite3 connection manager, PRAGMA setup, schema init
│   │   │   └── exceptions.py   # Custom domain exceptions & FastAPI handlers
│   │   ├── schemas/            # Pydantic v2 request/response models
│   │   │   ├── account.py
│   │   │   ├── category.py
│   │   │   ├── person.py
│   │   │   ├── transaction.py
│   │   │   ├── settlement.py
│   │   │   └── dashboard.py
│   │   ├── repositories/       # Raw SQLite3 queries & row mapping
│   │   │   ├── account_repo.py
│   │   │   ├── category_repo.py
│   │   │   ├── person_repo.py
│   │   │   ├── transaction_repo.py
│   │   │   ├── settlement_repo.py
│   │   │   └── dashboard_repo.py
│   │   ├── services/           # Business rules, split validation, atomic balance updates
│   │   │   ├── account_service.py
│   │   │   ├── person_service.py
│   │   │   ├── transaction_service.py
│   │   │   ├── settlement_service.py
│   │   │   └── dashboard_service.py
│   │   └── api/v1/
│   │       ├── router.py
│   │       ├── accounts.py
│   │       ├── categories.py
│   │       ├── persons.py
│   │       ├── transactions.py
│   │       ├── settlements.py
│   │       └── dashboard.py
│   └── tests/
│       ├── conftest.py
│       ├── test_transactions.py
│       ├── test_splits_settlements.py
│       └── test_dashboard.py
└── frontend/                   # React.js (Vite) Application
    ├── package.json
    └── src/
        ├── api/                # Axios/Fetch client modules per resource
        ├── components/         # Shared UI (Navbar, FilterBar, SplitModal, SettleModal)
        └── pages/
            ├── MainDashboard.jsx       # KPIs, charts, daily/monthly/yearly & debt filters
            ├── TransactionsPage.jsx    # CRUD table & split editor
            ├── PersonDashboard.jsx     # Person search, owes/owed summary & ledger
            └── BankAccountsPage.jsx    # Unlinked bank profile management
```

---

## 3. Database Design (SQLite3)

### 3.1 Entity-Relationship Diagram

```mermaid
erDiagram
    BANK_ACCOUNTS ||--o{ TRANSACTIONS : "funds / receives"
    BANK_ACCOUNTS ||--o{ SETTLEMENTS : "optional account"
    CATEGORIES ||--o{ TRANSACTIONS : "categorizes"
    PERSONS ||--o{ TRANSACTIONS : "paid_by (optional)"
    PERSONS ||--o{ TRANSACTION_SPLITS : "owes share"
    PERSONS ||--o{ SETTLEMENTS : "settles with"
    TRANSACTIONS ||--o{ TRANSACTION_SPLITS : "splits into"

    BANK_ACCOUNTS {
        int id PK
        text bank_name
        text account_number
        text account_type
        real current_balance
        text created_at
        text updated_at
    }

    CATEGORIES {
        int id PK
        text name UK
        text type
        text icon
    }

    PERSONS {
        int id PK
        text name
        text phone
        text email
        text notes
        text created_at
    }

    TRANSACTIONS {
        int id PK
        text type
        real amount
        real my_share_amount
        text description
        text transaction_at
        int category_id FK
        int bank_account_id FK
        int paid_by_person_id FK
        text created_at
        text updated_at
    }

    TRANSACTION_SPLITS {
        int id PK
        int transaction_id FK
        int person_id FK
        real share_amount
    }

    SETTLEMENTS {
        int id PK
        int person_id FK
        text direction
        real amount
        int bank_account_id FK
        text settled_at
        text note
        text created_at
    }
```

### 3.2 SQLite DDL Schema

```sql
PRAGMA foreign_keys = ON;

-- 1. Bank Account Profiles (Unlinked / Manual Tracking)
CREATE TABLE IF NOT EXISTS bank_accounts (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    bank_name       TEXT NOT NULL,
    account_number  TEXT NOT NULL,          -- Stored masked or last 4-6 digits (e.g., "XXXX1234")
    account_type    TEXT NOT NULL DEFAULT 'SAVINGS' CHECK (account_type IN ('SAVINGS', 'CHECKING', 'CASH', 'WALLET')),
    current_balance REAL NOT NULL DEFAULT 0.0,
    created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- 2. Categories
CREATE TABLE IF NOT EXISTS categories (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
    type        TEXT NOT NULL CHECK (type IN ('EXPENSE', 'INCOME', 'BOTH')),
    icon        TEXT
);

-- 3. Persons (Contacts for Split Expenses)
CREATE TABLE IF NOT EXISTS persons (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL COLLATE NOCASE,
    phone       TEXT,
    email       TEXT,
    notes       TEXT,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_persons_name ON persons(name);

-- 4. Transactions
CREATE TABLE IF NOT EXISTS transactions (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    type              TEXT NOT NULL CHECK (type IN ('EXPENSE', 'INCOME')),
    amount            REAL NOT NULL CHECK (amount > 0),
    my_share_amount   REAL NOT NULL CHECK (my_share_amount >= 0),
    description       TEXT NOT NULL,
    transaction_at    TEXT NOT NULL,        -- ISO-8601 UTC: '2026-11-26T14:30:00Z'
    category_id       INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
    bank_account_id   INTEGER REFERENCES bank_accounts(id) ON DELETE SET NULL,
    paid_by_person_id INTEGER REFERENCES persons(id) ON DELETE RESTRICT, -- NULL means SELF paid
    created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_tx_at ON transactions(transaction_at);
CREATE INDEX IF NOT EXISTS idx_tx_type_at ON transactions(type, transaction_at);
CREATE INDEX IF NOT EXISTS idx_tx_category ON transactions(category_id);
CREATE INDEX IF NOT EXISTS idx_tx_paid_by ON transactions(paid_by_person_id);

-- 5. Transaction Splits (Other persons involved in a transaction)
CREATE TABLE IF NOT EXISTS transaction_splits (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    transaction_id  INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    person_id       INTEGER NOT NULL REFERENCES persons(id) ON DELETE RESTRICT,
    share_amount    REAL NOT NULL CHECK (share_amount > 0),
    UNIQUE(transaction_id, person_id)
);
CREATE INDEX IF NOT EXISTS idx_splits_person ON transaction_splits(person_id);
CREATE INDEX IF NOT EXISTS idx_splits_tx ON transaction_splits(transaction_id);

-- 6. Settlements (Full or Custom Amount Settlements)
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
```

---

## 4. Core Domain Logic & Algorithms

### 4.1 Split & Net Balance Calculation

For any transaction `T`:
- **Invariant:** `round(T.my_share_amount + SUM(splits.share_amount), 2) == round(T.amount, 2)`
- **If `T.paid_by_person_id IS NULL` (Self paid):**
  - Every row in `transaction_splits` for `T` represents an amount that `person_id` **owes Self**.
  - Self's bank account (if `T.bank_account_id` is set) is debited by `T.amount` (for `EXPENSE`).
- **If `T.paid_by_person_id == P` (Person `P` paid):**
  - Self **owes `P`** the value of `T.my_share_amount`.
  - Self's bank account is **not** debited at transaction time (money leaves Self's bank only when a settlement is recorded).

#### Person `P` Balance Formula (Till Now)

For a given `person_id = P`:

1. **They Owe Me (Gross):**
   $$O_{them} = \sum (\text{split.share\_amount}) \quad \text{where } t.\text{paid\_by\_person\_id IS NULL} \land \text{split.person\_id} = P$$
2. **I Owe Them (Gross):**
   $$O_{me} = \sum (t.\text{my\_share\_amount}) \quad \text{where } t.\text{paid\_by\_person\_id} = P$$
3. **Settled by Them (Received from `P`):**
   $$S_{them} = \sum (s.\text{amount}) \quad \text{where } s.\text{person\_id} = P \land s.\text{direction} = \text{'RECEIVED\_FROM\_PERSON'}$$
4. **Settled by Me (Paid to `P`):**
   $$S_{me} = \sum (s.\text{amount}) \quad \text{where } s.\text{person\_id} = P \land s.\text{direction} = \text{'PAID\_TO\_PERSON'}$$
5. **Net Balance:**
   $$\text{Net} = \text{round}\big((O_{them} - S_{them}) - (O_{me} - S_{me}), 2\big)$$
   - `Net > 0` → **`P` owes Self** `Net`.
   - `Net < 0` → **Self owes `P`** `|Net|`.
   - `Net == 0` → **Settled**.

### 4.2 Settlement Flows ("Mark as Settled" vs. "Custom Amount")

Max allowed settlement is strictly capped at `abs(net_balance)` (the current owing amount).

```mermaid
sequenceDiagram
    actor User
    participant UI as React.js Frontend
    participant API as FastAPI Settlement Router
    participant Svc as SettlementService
    participant DB as SQLite3 (Atomic Tx)

    User->>UI: Click "Mark Settled" or enter Custom Amount
    UI->>API: POST /api/v1/settlements (person_id, mode="FULL"|"CUSTOM", amount?, bank_account_id?)
    API->>Svc: create_settlement(payload)
    Svc->>DB: BEGIN IMMEDIATE
    Svc->>DB: Query Net Balance for person_id
    alt Net Balance == 0
        Svc-->>API: 400 Bad Request ("Already settled")
    else mode == "FULL"
        Svc->>Svc: amount = round(abs(net_balance), 2)
        Svc->>Svc: direction = RECEIVED_FROM_PERSON if net > 0 else PAID_TO_PERSON
    else mode == "CUSTOM"
        Svc->>Svc: Validate 0 < amount <= round(abs(net_balance), 2)
        Svc->>Svc: direction = RECEIVED_FROM_PERSON if net > 0 else PAID_TO_PERSON
    end
    Svc->>DB: INSERT INTO settlements
    opt bank_account_id provided
        Svc->>DB: UPDATE bank_accounts SET current_balance = ROUND(current_balance +/- amount, 2)
    end
    Svc->>DB: COMMIT
    Svc-->>API: 201 Created (Settlement + updated Net Balance)
```

### 4.3 Bank Account Balance Synchronization

All mutations affecting a `bank_account_id` execute inside a single SQLite transaction (`with conn:`):

| Operation | Bank Balance Delta |
| :--- | :--- |
| Create `EXPENSE` (paid by Self) | `current_balance = ROUND(current_balance - amount, 2)` |
| Create `INCOME` | `current_balance = ROUND(current_balance + amount, 2)` |
| Update Transaction | Reverse old delta on old `bank_account_id`, apply new delta on new `bank_account_id` |
| Delete Transaction | Reverse delta on `bank_account_id` |
| Create Settlement (`RECEIVED_FROM_PERSON`) | `current_balance = ROUND(current_balance + amount, 2)` |
| Create Settlement (`PAID_TO_PERSON`) | `current_balance = ROUND(current_balance - amount, 2)` |

> [!NOTE]
> If `paid_by_person_id` is not `NULL`, Self did not pay out of pocket, so `bank_account_id` is ignored/nullified on transaction creation and no bank balance change occurs until settlement.

---

## 5. REST API Specification

Base URL: `/api/v1`

### 5.1 Bank Account Profiles (`/accounts`)

| Method | Endpoint | Description | Request / Query | Response |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/accounts` | Create bank profile | `{bank_name, account_number, account_type, current_balance}` | `201` Account object |
| `GET` | `/accounts` | List all bank profiles + total balance | — | `200` `{items: [...], total_balance}` |
| `GET` | `/accounts/{id}` | Get single bank profile | — | `200` Account object |
| `PATCH` | `/accounts/{id}` | Update bank details or manual balance adjustment | `{bank_name?, account_number?, current_balance?}` | `200` Updated account |
| `DELETE` | `/accounts/{id}` | Delete profile (sets `bank_account_id=NULL` on linked txs) | — | `204` No Content |

### 5.2 Categories (`/categories`)

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/categories` | List all categories (seeded defaults: Food, Transport, Rent, Utilities, Shopping, Entertainment, Salary, Freelance, Other) |
| `POST` | `/categories` | Create custom category `{name, type, icon?}` |

### 5.3 Persons & Person Dashboard (`/persons`)

| Method | Endpoint | Description | Query / Body |
| :--- | :--- | :--- | :--- |
| `POST` | `/persons` | Save a new person | `{name, phone?, email?, notes?}` |
| `GET` | `/persons` | **Search persons by name** (`?q=alice`) with current net balance summary | `q: str`, `limit`, `offset` |
| `GET` | `/persons/{id}/dashboard` | **Person Dashboard**: returns owes-me, I-owe, settled totals, net balance, and unified chronological ledger of shared transactions + settlements | `start_date?`, `end_date?` |
| `PATCH` | `/persons/{id}` | Update person details | `{name?, phone?, email?, notes?}` |
| `DELETE` | `/persons/{id}` | Delete person (fails with `409 Conflict` if referenced by transactions/settlements) | — |

**Sample `GET /persons/{id}/dashboard` Response:**
```json
{
  "person": { "id": 3, "name": "Alice", "phone": "9876543210" },
  "summary": {
    "total_they_owe_me": 1500.00,
    "total_i_owe_them": 400.00,
    "total_settled_by_them": 500.00,
    "total_settled_by_me": 0.00,
    "net_balance": 600.00,
    "status": "OWES_ME"
  },
  "ledger": [
    {
      "entry_type": "TRANSACTION",
      "id": 42,
      "timestamp": "2026-11-25T19:00:00Z",
      "description": "Dinner at Olive",
      "total_amount": 3000.00,
      "paid_by": "SELF",
      "person_share": 1500.00,
      "my_share": 1500.00
    },
    {
      "entry_type": "SETTLEMENT",
      "id": 7,
      "timestamp": "2026-11-26T10:00:00Z",
      "direction": "RECEIVED_FROM_PERSON",
      "amount": 500.00,
      "note": "Partial UPI transfer"
    }
  ]
}
```

### 5.4 Transactions CRUD (`/transactions`)

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/transactions` | Create transaction (with optional `splits` array and `bank_account_id`) |
| `GET` | `/transactions` | List transactions with pagination & filters (`type`, `category_id`, `person_id`, `bank_account_id`, `start_date`, `end_date`, `q`) |
| `GET` | `/transactions/{id}` | Get transaction detail including all `splits` |
| `PUT` | `/transactions/{id}` | Full update of transaction & splits (recalculates bank balance atomically) |
| `DELETE` | `/transactions/{id}` | Delete transaction & cascade splits (reverses bank balance atomically) |

**Sample `POST /transactions` Payload:**
```json
{
  "type": "EXPENSE",
  "amount": 1200.00,
  "my_share_amount": 600.00,
  "description": "Team Lunch",
  "transaction_at": "2026-11-26T13:15:00Z",
  "category_id": 1,
  "bank_account_id": 2,
  "paid_by_person_id": null,
  "splits": [
    { "person_id": 3, "share_amount": 600.00 }
  ]
}
```

### 5.5 Settlements (`/settlements`)

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/settlements` | Record full (`mode: "FULL"`) or partial (`mode: "CUSTOM"`, `amount`) settlement |
| `GET` | `/settlements` | List settlement history (filterable by `person_id`) |
| `DELETE` | `/settlements/{id}` | Undo a settlement (reverses bank balance if linked) |

### 5.6 Main Analytics Dashboard (`/dashboard`)

**Endpoint:** `GET /api/v1/dashboard`

**Query Parameters:**
- `granularity`: `daily` | `monthly` | `yearly` (default: `monthly`)
- `start_date`: ISO-8601 date/datetime (optional)
- `end_date`: ISO-8601 date/datetime (optional)
- `type`: `INCOME` | `EXPENSE` | `ALL` (default: `ALL`)
- `category_id`: `int` (optional)
- `debt_filter`: `OWES_BY` | `I_OWES` | `ALL` (optional — filters to transactions where others owe me or I owe others)
- `bank_account_id`: `int` (optional)

**Response Structure:**
```json
{
  "filters_applied": { "granularity": "monthly", "type": "ALL" },
  "kpis": {
    "total_income": 50000.00,
    "total_expense": 18500.00,
    "net_cashflow": 31500.00,
    "total_owes_by_others": 1200.00,
    "total_i_owe_others": 450.00,
    "total_bank_balance": 124500.00
  },
  "time_series": [
    { "period": "2026-10", "income": 25000.00, "expense": 9000.00 },
    { "period": "2026-11", "income": 25000.00, "expense": 9500.00 }
  ],
  "category_breakdown": [
    { "category_id": 1, "category_name": "Food", "total": 4500.00, "percentage": 24.3, "tx_count": 18 }
  ],
  "transactions": [ ... ]
}
```

#### Key SQLite Aggregation Pattern (`time_series`)
```sql
SELECT
    CASE :granularity
        WHEN 'daily'   THEN strftime('%Y-%m-%d', transaction_at)
        WHEN 'monthly' THEN strftime('%Y-%m', transaction_at)
        WHEN 'yearly'  THEN strftime('%Y', transaction_at)
    END AS period,
    ROUND(SUM(CASE WHEN type = 'INCOME'  THEN amount ELSE 0.0 END), 2) AS income,
    ROUND(SUM(CASE WHEN type = 'EXPENSE' THEN amount ELSE 0.0 END), 2) AS expense
FROM transactions
WHERE (:start_date IS NULL OR transaction_at >= :start_date)
  AND (:end_date   IS NULL OR transaction_at <= :end_date)
  AND (:category_id IS NULL OR category_id = :category_id)
  AND (:bank_account_id IS NULL OR bank_account_id = :bank_account_id)
GROUP BY period
ORDER BY period ASC;
```

---

## 6. React.js Frontend Architecture

### 6.1 Pages & Component Responsibilities

| Page / Route | Key Components | Backend Endpoints Consumed |
| :--- | :--- | :--- |
| `/` (`MainDashboard`) | `KpiCards`, `DashboardFilterBar` (daily/monthly/yearly, income/expense, category, owes by / I owes), `CashflowChart`, `CategoryBreakdownChart`, `RecentTransactionsTable` | `GET /dashboard`, `GET /categories`, `GET /accounts` |
| `/transactions` (`TransactionsPage`) | `TransactionFormModal` (supports adding saved/new persons & split amounts), `TransactionTable` (edit/delete actions) | `GET/POST/PUT/DELETE /transactions`, `GET/POST /persons`, `GET /categories`, `GET /accounts` |
| `/persons` (`PersonDashboard`) | `PersonSearchInput` (debounced `?q=`), `PersonSummaryCards` (owes me / I owe / net), `SettlementModal` ("Mark as Settled" button + "Custom Amount" input capped at `abs(net_balance)`), `PersonLedgerTable` | `GET /persons?q=`, `GET /persons/{id}/dashboard`, `POST /settlements` |
| `/accounts` (`BankAccountsPage`) | `AccountCardList`, `AccountFormModal` (bank name, account no, type, current balance) | `GET/POST/PATCH/DELETE /accounts` |

### 6.2 FastAPI CORS Configuration
```python
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],  # Vite React dev server
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
```

---

## 7. Pydantic Validation Rules

1. **Split Sum Invariant:** In `TransactionCreate` / `TransactionUpdate`, a `@model_validator(mode="after")` verifies:
   - `abs((my_share_amount + sum(s.share_amount for s in splits)) - amount) < 0.01` (with values rounded to 2 decimal places).
   - No duplicate `person_id` entries in `splits`.
   - If `paid_by_person_id is not None`, `type` must be `EXPENSE` and `paid_by_person_id` cannot appear in `splits` as owing Self.
2. **Settlement Validation:**
   - `mode == "CUSTOM"` requires `0 < amount <= round(abs(current_net_balance), 2)`. Any attempt to settle more than the owing amount returns `400 Bad Request`.
   - `mode == "FULL"` ignores/omits `amount` and settles `round(abs(current_net_balance), 2)`.
3. **Account Number Sanitization:** Store only masked or last-4/last-6 characters (e.g., `XXXX1234`) or validate length `4..20` alphanumeric characters since bank accounts are unlinked profiles.

---

## 8. Error Handling & Concurrency

- **Standard Error Envelope:**
  ```json
  { "error": { "code": "SETTLEMENT_EXCEEDS_OWING", "message": "Custom amount exceeds net balance owed." } }
  ```
- **SQLite Locking:** Use `sqlite3.connect(db_path, timeout=10.0, check_same_thread=False)` with `BEGIN IMMEDIATE` for write transactions (create/update/delete transaction, create settlement) so balance checks and updates are serialized and race-free.
- **Dependency Injection:** FastAPI `get_db()` yields a connection per request and ensures `conn.close()` in a `finally` block.

---

## 9. Testing Strategy

1. **Unit Tests (Service Layer):**
   - Split sum mismatch raises `422 Unprocessable Entity`.
   - Net balance calculation with mixed Self-paid and Person-paid transactions + partial settlements.
2. **Integration Tests (FastAPI `TestClient` + Temp SQLite DB):**
   - Full CRUD lifecycle for `transactions` verifying `bank_accounts.current_balance` increments/decrements accurately on create, update, and delete.
   - `GET /persons?q=...` case-insensitive search and `GET /persons/{id}/dashboard` ledger ordering.
   - `POST /settlements` in `FULL` and `CUSTOM` modes, plus rejecting any overpayment (`amount > abs(net_balance)`).
   - `GET /dashboard` across `daily`, `monthly`, `yearly`, `category_id`, `owes_by`, and `i_owes` filters.
