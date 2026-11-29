import React, { useState, useEffect } from 'react'
import { api } from '../api/client'
import { useCurrency } from '../context/CurrencyContext'
import TransactionModal from '../components/TransactionModal'

export default function MainDashboard() {
  const { currencySymbol, formatAmount } = useCurrency()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [categories, setCategories] = useState([])
  const [accounts, setAccounts] = useState([])
  const [isModalOpen, setIsModalOpen] = useState(false)

  const [filters, setFilters] = useState({
    granularity: 'monthly',
    type: 'ALL',
    category_id: '',
    bank_account_id: '',
    debt_filter: 'ALL',
    start_date: '',
    end_date: '',
  })

  useEffect(() => {
    Promise.all([api.getCategories(), api.getAccounts()])
      .then(([cats, accs]) => {
        setCategories(cats || [])
        setAccounts(accs.items || [])
      })
      .catch((err) => console.error(err))
  }, [])

  const loadDashboard = () => {
    setLoading(true)
    api
      .getDashboard(filters)
      .then((res) => setData(res))
      .catch((err) => alert(err.message))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    loadDashboard()
  }, [filters])

  const handleFilterChange = (key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }))
  }

  return (
    <div>
      {/* Header with Quick Add Button */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
        <div>
          <h1 style={{ fontSize: '1.75rem', fontWeight: 700 }}>Financial Analytics Dashboard</h1>
          <p style={{ color: 'var(--text-muted)' }}>Track expenditure, split balances, and account net worth.</p>
        </div>
        <button
          className="btn"
          style={{ fontSize: '1rem', padding: '0.6rem 1.25rem' }}
          onClick={() => setIsModalOpen(true)}
        >
          + Add Transaction
        </button>
      </div>

      {/* Filter Bar */}
      <div className="card" style={{ marginBottom: '1.5rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center' }}>
          <div>
            <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)' }}>Granularity</label>
            <select
              className="select"
              value={filters.granularity}
              onChange={(e) => handleFilterChange('granularity', e.target.value)}
            >
              <option value="daily">Daily</option>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </select>
          </div>

          <div>
            <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)' }}>Flow Type</label>
            <select
              className="select"
              value={filters.type}
              onChange={(e) => handleFilterChange('type', e.target.value)}
            >
              <option value="ALL">All Flows</option>
              <option value="EXPENSE">Expense Only</option>
              <option value="INCOME">Income Only</option>
            </select>
          </div>

          <div>
            <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)' }}>Category</label>
            <select
              className="select"
              value={filters.category_id}
              onChange={(e) => handleFilterChange('category_id', e.target.value)}
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)' }}>Account / Card</label>
            <select
              className="select"
              value={filters.bank_account_id}
              onChange={(e) => handleFilterChange('bank_account_id', e.target.value)}
            >
              <option value="">All Accounts</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.bank_name} ({a.account_number})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)' }}>Split / Debt Status</label>
            <select
              className="select"
              value={filters.debt_filter}
              onChange={(e) => handleFilterChange('debt_filter', e.target.value)}
            >
              <option value="ALL">All Debt Status</option>
              <option value="OWES_BY">Owes By Others (They Owe Me)</option>
              <option value="I_OWES">I Owes Others</option>
            </select>
          </div>

          <div>
            <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)' }}>Start Date</label>
            <input
              type="date"
              className="input"
              value={filters.start_date}
              onChange={(e) => handleFilterChange('start_date', e.target.value)}
            />
          </div>

          <div>
            <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)' }}>End Date</label>
            <input
              type="date"
              className="input"
              value={filters.end_date}
              onChange={(e) => handleFilterChange('end_date', e.target.value)}
            />
          </div>
        </div>
      </div>

      {loading && <p>Loading analytics...</p>}

      {data && !loading && (
        <>
          {/* KPI Cards */}
          <div className="grid grid-3" style={{ marginBottom: '1.5rem' }}>
            <div className="card">
              <div className="card-title">Total Income</div>
              <div className="card-value" style={{ color: 'var(--success)' }}>
                {formatAmount(data.kpis.total_income)}
              </div>
            </div>
            <div className="card">
              <div className="card-title">Total Expense</div>
              <div className="card-value" style={{ color: 'var(--danger)' }}>
                {formatAmount(data.kpis.total_expense)}
              </div>
            </div>
            <div className="card">
              <div className="card-title">Net Cashflow</div>
              <div
                className="card-value"
                style={{ color: data.kpis.net_cashflow >= 0 ? 'var(--success)' : 'var(--danger)' }}
              >
                {formatAmount(data.kpis.net_cashflow)}
              </div>
            </div>
            <div className="card">
              <div className="card-title">Total Owed by Others</div>
              <div className="card-value" style={{ color: 'var(--primary)' }}>
                {formatAmount(data.kpis.total_owes_by_others)}
              </div>
            </div>
            <div className="card">
              <div className="card-title">Total I Owe Others</div>
              <div className="card-value" style={{ color: 'var(--warning)' }}>
                {formatAmount(data.kpis.total_i_owe_others)}
              </div>
            </div>
            <div className="card">
              <div className="card-title">Total Bank &amp; Card Balance</div>
              <div className="card-value">{formatAmount(data.kpis.total_bank_balance)}</div>
            </div>
          </div>

          {/* Time Series & Category Breakdown */}
          <div className="grid grid-2" style={{ marginBottom: '1.5rem' }}>
            <div className="card">
              <h2 style={{ fontSize: '1.1rem', marginBottom: '1rem' }}>
                Cashflow Over Time ({filters.granularity})
              </h2>
              {data.time_series.length === 0 ? (
                <p style={{ color: 'var(--text-muted)' }}>No data for selected period.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  {data.time_series.map((pt) => (
                    <div
                      key={pt.period}
                      style={{
                        padding: '0.5rem',
                        borderBottom: '1px solid var(--border)',
                        display: 'flex',
                        justifyContent: 'space-between',
                      }}
                    >
                      <span style={{ fontWeight: 600 }}>{pt.period}</span>
                      <span>
                        <span style={{ color: 'var(--success)', marginRight: '1rem' }}>
                          +{formatAmount(pt.income)}
                        </span>
                        <span style={{ color: 'var(--danger)' }}>-{formatAmount(pt.expense)}</span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="card">
              <h2 style={{ fontSize: '1.1rem', marginBottom: '1rem' }}>Category Expenditure</h2>
              {data.category_breakdown.length === 0 ? (
                <p style={{ color: 'var(--text-muted)' }}>No expenses recorded.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  {data.category_breakdown.map((cat) => (
                    <div key={cat.category_id}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.25rem' }}>
                        <span>
                          <strong>{cat.category_name}</strong> ({cat.tx_count} txs)
                        </span>
                        <span>
                          {formatAmount(cat.total)} ({cat.percentage}%)
                        </span>
                      </div>
                      <div style={{ height: 8, background: '#f1f5f9', borderRadius: 4, overflow: 'hidden' }}>
                        <div
                          style={{
                            width: `${cat.percentage}%`,
                            height: '100%',
                            background: 'var(--primary)',
                            borderRadius: 4,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Recent Filtered Transactions */}
          <div className="card">
            <h2 style={{ fontSize: '1.1rem', marginBottom: '1rem' }}>Recent Matching Transactions</h2>
            <div className="table-container">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Description</th>
                    <th>Category</th>
                    <th>Paid By</th>
                    <th>Amount</th>
                    <th>My Share</th>
                    <th>Splits</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recent_transactions.map((tx) => (
                    <tr key={tx.id}>
                      <td>{tx.transaction_at.substring(0, 10)}</td>
                      <td>{tx.description}</td>
                      <td>
                        <span className="badge badge-neutral">{tx.category_name}</span>
                      </td>
                      <td>{tx.paid_by_person_name || 'Self'}</td>
                      <td style={{ fontWeight: 600, color: tx.type === 'INCOME' ? 'var(--success)' : 'inherit' }}>
                        {tx.type === 'INCOME' ? '+' : '-'}{formatAmount(tx.amount)}
                      </td>
                      <td>{formatAmount(tx.my_share_amount)}</td>
                      <td>
                        {tx.splits.length > 0
                          ? tx.splits.map((s) => `${s.person_name} (${formatAmount(s.share_amount)})`).join(', ')
                          : 'None'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Floating Action Button (FAB) for fast mobile/desktop creation */}
      <button
        onClick={() => setIsModalOpen(true)}
        style={{
          position: 'fixed',
          bottom: '2rem',
          right: '2rem',
          width: '56px',
          height: '56px',
          borderRadius: '50%',
          background: 'var(--primary)',
          color: '#fff',
          border: 'none',
          boxShadow: '0 4px 12px rgba(79, 70, 229, 0.4)',
          fontSize: '2rem',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          zIndex: 50,
          transition: 'transform 0.2s',
        }}
        title="Add Transaction"
      >
        +
      </button>

      {/* Reusable Transaction Creation Modal */}
      <TransactionModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSuccess={loadDashboard}
      />
    </div>
  )
}
