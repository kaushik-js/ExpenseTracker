import React from 'react'
import { NavLink, Route, Routes } from 'react-router-dom'
import { CurrencyProvider, useCurrency } from './context/CurrencyContext'
import MainDashboard from './pages/MainDashboard.jsx'
import TransactionsPage from './pages/TransactionsPage.jsx'
import PersonDashboard from './pages/PersonDashboard.jsx'
import BankAccountsPage from './pages/BankAccountsPage.jsx'
import CategoriesPage from './pages/CategoriesPage.jsx'
import BackupRestorePage from './pages/BackupRestorePage.jsx'
import ProfilePage from './pages/ProfilePage.jsx'
import RecycleBinPage from './pages/RecycleBinPage.jsx'

function AppNavigation() {
  const { profile, currencySymbol } = useCurrency()

  return (
    <header className="navbar">
      <NavLink to="/" className="navbar-brand">
        ExpenseTracker
      </NavLink>
      <nav className="nav-links" style={{ flexWrap: 'wrap' }}>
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
          to="/bin"
          className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
        >
          🗑️ Bin
        </NavLink>
        <NavLink
          to="/backup"
          className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
        >
          Backup &amp; Restore
        </NavLink>
        <NavLink
          to="/profile"
          className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
          style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}
        >
          <span>👤 {profile?.name || 'Profile'}</span>
          <span className="badge badge-neutral" style={{ fontSize: '0.75rem', padding: '0.1rem 0.4rem' }}>
            {currencySymbol}
          </span>
        </NavLink>
      </nav>
    </header>
  )
}

export default function App() {
  return (
    <CurrencyProvider>
      <div>
        <AppNavigation />
        <main className="container">
          <Routes>
            <Route path="/" element={<MainDashboard />} />
            <Route path="/transactions" element={<TransactionsPage />} />
            <Route path="/persons" element={<PersonDashboard />} />
            <Route path="/accounts" element={<BankAccountsPage />} />
            <Route path="/categories" element={<CategoriesPage />} />
            <Route path="/bin" element={<RecycleBinPage />} />
            <Route path="/backup" element={<BackupRestorePage />} />
            <Route path="/profile" element={<ProfilePage />} />
          </Routes>
        </main>
      </div>
    </CurrencyProvider>
  )
}
