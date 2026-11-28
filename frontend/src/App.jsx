import React from 'react'
import { NavLink, Route, Routes } from 'react-router-dom'
import MainDashboard from './pages/MainDashboard.jsx'
import TransactionsPage from './pages/TransactionsPage.jsx'
import PersonDashboard from './pages/PersonDashboard.jsx'
import BankAccountsPage from './pages/BankAccountsPage.jsx'
import CategoriesPage from './pages/CategoriesPage.jsx'
import BackupRestorePage from './pages/BackupRestorePage.jsx'

export default function App() {
  return (
    <div>
      <header className="navbar">
        <NavLink to="/" className="navbar-brand">
          ExpenseTracker
        </NavLink>
        <nav className="nav-links">
          <NavLink
            to="/"
            end
            className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
          >
            Dashboard
          </NavLink>
          <NavLink
            to="/transactions"
            className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
          >
            Transactions
          </NavLink>
          <NavLink
            to="/persons"
            className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
          >
            Persons &amp; Splits
          </NavLink>
          <NavLink
            to="/accounts"
            className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
          >
            Accounts &amp; Transfers
          </NavLink>
          <NavLink
            to="/categories"
            className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
          >
            Categories
          </NavLink>
          <NavLink
            to="/backup"
            className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
          >
            Backup &amp; Restore
          </NavLink>
        </nav>
      </header>

      <main className="container">
        <Routes>
          <Route path="/" element={<MainDashboard />} />
          <Route path="/transactions" element={<TransactionsPage />} />
          <Route path="/persons" element={<PersonDashboard />} />
          <Route path="/accounts" element={<BankAccountsPage />} />
          <Route path="/categories" element={<CategoriesPage />} />
          <Route path="/backup" element={<BackupRestorePage />} />
        </Routes>
      </main>
    </div>
  )
}
