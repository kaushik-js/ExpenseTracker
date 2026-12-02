import React, { useState } from 'react'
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
  const { profile, currencySymbol, syncState } = useCurrency()
  const [menuOpen, setMenuOpen] = useState(false)

  const closeMenu = () => setMenuOpen(false)

  return (
    <header className="navbar">
      <div className="navbar-top">
        <NavLink to="/" className="navbar-brand" onClick={closeMenu}>
          ExpenseTracker
        </NavLink>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <NavLink
            to="/backup"
            onClick={closeMenu}
            className="mobile-only badge badge-neutral"
            style={{ textDecoration: 'none', padding: '0.3rem 0.5rem', fontSize: '0.75rem' }}
            title={syncState.linked ? `Synced (v${syncState.version})` : 'Local Browser DB'}
          >
            {syncState.linked ? '☁️ Synced' : '🔒 Local'}
          </NavLink>
          <NavLink
            to="/profile"
            onClick={closeMenu}
            className="mobile-only badge badge-neutral"
            style={{ textDecoration: 'none', padding: '0.3rem 0.55rem', fontSize: '0.8rem' }}
          >
            👤 {currencySymbol}
          </NavLink>
          <button
            type="button"
            className="mobile-menu-btn"
            aria-label="Toggle navigation menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((o) => !o)}
          >
            {menuOpen ? '✕' : '☰'}
          </button>
        </div>
      </div>

      <nav className={`nav-links ${menuOpen ? 'open' : ''}`}>
        <NavLink
          to="/"
          end
          onClick={closeMenu}
          className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
        >
          Dashboard
        </NavLink>
        <NavLink
          to="/transactions"
          onClick={closeMenu}
          className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
        >
          Transactions
        </NavLink>
        <NavLink
          to="/persons"
          onClick={closeMenu}
          className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
        >
          Persons &amp; Splits
        </NavLink>
        <NavLink
          to="/accounts"
          onClick={closeMenu}
          className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
        >
          Accounts &amp; Transfers
        </NavLink>
        <NavLink
          to="/categories"
          onClick={closeMenu}
          className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
        >
          Categories
        </NavLink>
        <NavLink
          to="/bin"
          onClick={closeMenu}
          className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
        >
          🗑️ Bin
        </NavLink>
        <NavLink
          to="/backup"
          onClick={closeMenu}
          className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
          style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}
        >
          <span>Backup &amp; Sync</span>
          <span
            className={`badge ${syncState.linked ? 'badge-success' : 'badge-neutral'}`}
            style={{ fontSize: '0.7rem', padding: '0.08rem 0.35rem' }}
          >
            {syncState.linked ? '☁️' : '🔒'}
          </span>
        </NavLink>
        <NavLink
          to="/profile"
          onClick={closeMenu}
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

function AppContent() {
  const { dbRevision, storageStats, syncState } = useCurrency()
  const [bannerDismissed, setBannerDismissed] = useState(false)

  return (
    <div>
      <AppNavigation />
      <main className="container">
        {storageStats?.legacyImported && !bannerDismissed && (
          <div
            className="card"
            style={{
              marginBottom: '1rem',
              background: '#ecfdf5',
              borderColor: '#6ee7b7',
              color: '#065f46',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '0.75rem',
            }}
          >
            <span style={{ fontSize: '0.9rem' }}>
              Your existing data was imported into this device&apos;s private local SQLite database. Want to sync it to another device? Visit{' '}
              <NavLink to="/backup" style={{ color: '#065f46', fontWeight: 700 }}>
                Backup &amp; Sync
              </NavLink>
              .
            </span>
            <button type="button" className="close-btn" onClick={() => setBannerDismissed(true)}>
              &times;
            </button>
          </div>
        )}
        {syncState.status === 'conflict' && (
          <div
            className="card"
            style={{
              marginBottom: '1rem',
              background: '#fef2f2',
              borderColor: '#fca5a5',
              color: '#991b1b',
              fontSize: '0.9rem',
            }}
          >
            Sync conflict detected: {syncState.error}{' '}
            <NavLink to="/backup" style={{ color: '#991b1b', fontWeight: 700 }}>
              Resolve in Backup &amp; Sync
            </NavLink>
          </div>
        )}
        <Routes key={dbRevision}>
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
  )
}

export default function App() {
  return (
    <CurrencyProvider>
      <AppContent />
    </CurrencyProvider>
  )
}
