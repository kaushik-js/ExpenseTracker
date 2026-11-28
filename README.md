# Expense Tracker Web Application

A full-stack Expense Tracker web application built with **React.js (Vite)**, **Python FastAPI**, and **SQLite3**.

## Features

- **Transactions CRUD:** Track income and expenses with date/time, description, category, and optional bank account.
- **Split Expenses & Person Tracking:** Save contacts, split transactions with multiple people, and track who paid (`Self` vs. another person).
- **Person Search & Dashboard:** Search any person by name to view a dedicated ledger of shared transactions, how much they owe you, how much you owe them, and net balance.
- **Settlements:** Mark a balance as **Settled** in full or record a **Custom Amount** settlement (capped at the current owing amount).
- **Main Analytics Dashboard:** Analyze expenditure and cashflow with `daily`, `monthly`, and `yearly` granularity, plus filters for `income`, `expense`, `category`, `owes by`, and `I owes`.
- **Bank & Credit Card Profiles:** Maintain unlinked profiles (`SAVINGS`, `CHECKING`, `CREDIT_CARD`, `CASH`, `WALLET`) that automatically sync with transactions and settlements.
- **Inter-Account Transfers:** Transfer funds between any accounts (e.g. pay credit card bills from checking, ATM withdrawals) with full audit logging and automatic balance synchronization.
- **Customizable Categories:** Add, edit, or delete income and expense categories (with safe in-use protections).
- **Backup & Restore:** Generate live, ACID-consistent `.db` snapshots using SQLite's online backup API, and restore from any valid backup file with schema validation.

## Documentation

- [Low-Level Design (LLD)](./docs/LOW_LEVEL_DESIGN.md)

## Project Structure

```text
ExpenseTracker/
├── backend/          # FastAPI + SQLite3 REST API
├── frontend/         # React.js (Vite) SPA
├── docs/             # Architecture & Low-Level Design
└── README.md
```

## Getting Started

### 1. Backend Setup (FastAPI + SQLite3)

```bash
cd backend
python -m venv .venv

# Windows (PowerShell)
.venv\Scripts\Activate.ps1
# macOS / Linux
# source .venv/bin/activate

pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

> **Note:** You can run either `uvicorn app.main:app --reload --port 8000` or `uvicorn app:app --reload --port 8000`.

- API Base URL: `http://localhost:8000/api/v1`
- Interactive Swagger Docs: `http://localhost:8000/docs`

### 2. Frontend Setup (React.js + Vite)

```bash
cd frontend
npm install
npm run dev
```

- Frontend Dev Server: `http://localhost:5173` (proxies `/api` requests to `http://localhost:8000`)

### 3. Running Backend Tests

```bash
cd backend
pytest
```
