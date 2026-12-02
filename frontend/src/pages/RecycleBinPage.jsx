import React, { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api/client'
import { useCurrency } from '../context/CurrencyContext'

const ENTITY_TABS = [
  { key: '', label: 'All Items' },
  { key: 'transaction', label: 'Transactions' },
  { key: 'person', label: 'Contacts' },
  { key: 'category', label: 'Categories' },
  { key: 'account', label: 'Accounts & Cards' },
  { key: 'settlement', label: 'Settlements' },
  { key: 'transfer', label: 'Transfers' },
]

const ENTITY_BADGE_MAP = {
  transaction: { label: 'Transaction', cls: 'badge-neutral' },
  person: { label: 'Contact', cls: 'badge-warning' },
  category: { label: 'Category', cls: 'badge-neutral' },
  account: { label: 'Account', cls: 'badge-success' },
  settlement: { label: 'Settlement', cls: 'badge-success' },
  transfer: { label: 'Transfer', cls: 'badge-warning' },
}

export default function RecycleBinPage() {
  const { formatAmount } = useCurrency()
  const [items, setItems] = useState([])
  const [retentionDays, setRetentionDays] = useState(7)
  const [autoPurgedCount, setAutoPurgedCount] = useState(0)
  const [activeTab, setActiveTab] = useState('')
  const [loading, setLoading] = useState(true)
  const [feedback, setFeedback] = useState(null)

  const loadBin = () => {
    setLoading(true)
    api
      .getBin(activeTab)
      .then((res) => {
        setItems(res.items || [])
        setRetentionDays(res.retention_days ?? 7)
        setAutoPurgedCount(res.auto_purged_count || 0)
      })
      .catch((err) => alert(err.message))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    loadBin()
  }, [activeTab])

  const handleRestore = async (item) => {
    setFeedback(null)
    try {
      const res = await api.restoreBinItem(item.entity_type, item.entity_id)
      setFeedback({ type: 'success', text: res.message })
      loadBin()
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    }
  }

  const handlePermanentDelete = async (item) => {
    if (!confirm(`Permanently delete "${item.title}"? This action cannot be undone.`)) return
    setFeedback(null)
    try {
      const res = await api.permanentDeleteBinItem(item.entity_type, item.entity_id)
      setFeedback({ type: 'success', text: res.message })
      loadBin()
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    }
  }

  const handleEmptyBin = async () => {
    if (!confirm('Permanently delete ALL items in the Recycle Bin? This cannot be undone.')) return
    setFeedback(null)
    try {
      const res = await api.emptyBin()
      setFeedback({ type: 'success', text: res.message })
      loadBin()
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    }
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
        <div>
          <h1>Unified Recycle Bin</h1>
          <p style={{ color: 'var(--text-muted)' }}>
            Deleted items are kept for <strong>{retentionDays} day(s)</strong> before automatic permanent deletion.{' '}
            <Link to="/profile" style={{ color: 'var(--primary)' }}>
              Change retention in Profile
            </Link>
          </p>
        </div>
        {items.length > 0 && (
          <button className="btn btn-danger" onClick={handleEmptyBin}>
            Empty Bin ({items.length})
          </button>
        )}
      </div>

      {autoPurgedCount > 0 && (
        <div
          style={{
            marginBottom: '1rem',
            padding: '0.75rem',
            borderRadius: '6px',
            background: '#fef3c7',
            color: '#92400e',
            fontWeight: 500,
          }}
        >
          Auto-deleted {autoPurgedCount} expired item(s) older than {retentionDays} day(s).
        </div>
      )}

      {feedback && (
        <div
          style={{
            marginBottom: '1rem',
            padding: '0.75rem',
            borderRadius: '6px',
            background: feedback.type === 'success' ? '#d1fae5' : '#fee2e2',
            color: feedback.type === 'success' ? '#065f46' : '#991b1b',
            fontWeight: 500,
          }}
        >
          {feedback.text}
        </div>
      )}

      {/* Entity Type Filter Tabs */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1.25rem' }}>
        {ENTITY_TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            className={`btn btn-sm ${activeTab === tab.key ? '' : 'btn-secondary'}`}
            onClick={() => setActiveTab(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <p>Loading recycle bin...</p>
      ) : (
        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Type</th>
                <th>Item</th>
                <th>Details</th>
                <th>Amount</th>
                <th>Deleted On</th>
                <th>Auto-Delete</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.length === 0 ? (
                <tr>
                  <td colSpan="7" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem' }}>
                    The Recycle Bin is empty.
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const badge = ENTITY_BADGE_MAP[item.entity_type] || { label: item.entity_type, cls: 'badge-neutral' }
                  return (
                    <tr key={`${item.entity_type}-${item.entity_id}`}>
                      <td>
                        <span className={`badge ${badge.cls}`}>{badge.label}</span>
                      </td>
                      <td style={{ fontWeight: 600 }}>{item.title}</td>
                      <td style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>{item.subtitle}</td>
                      <td style={{ fontWeight: 600 }}>
                        {item.amount !== null && item.amount !== undefined ? formatAmount(item.amount) : '—'}
                      </td>
                      <td>{item.deleted_at.substring(0, 10)}</td>
                      <td>
                        <span className={`badge ${item.days_remaining <= 1 ? 'badge-danger' : 'badge-neutral'}`}>
                          {item.days_remaining}d left ({item.expires_at.substring(0, 10)})
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: '0.4rem' }}>
                          <button
                            type="button"
                            className="btn btn-success btn-sm"
                            onClick={() => handleRestore(item)}
                          >
                            Restore
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => handlePermanentDelete(item)}
                          >
                            Delete Forever
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
