import React, { useState, useEffect } from 'react'
import { useCurrency } from '../context/CurrencyContext'

export default function ProfilePage() {
  const { profile, updateProfile, loading } = useCurrency()
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    currency: 'INR',
    bin_retention_days: 7,
  })
  const [saving, setSaving] = useState(false)
  const [statusMessage, setStatusMessage] = useState(null)

  useEffect(() => {
    if (profile) {
      setFormData({
        name: profile.name || '',
        email: profile.email || '',
        phone: profile.phone || '',
        currency: profile.currency || 'INR',
        bin_retention_days: profile.bin_retention_days ?? 7,
      })
    }
  }, [profile])

  const handleSubmit = async (e) => {
    e.preventDefault()
    setSaving(true)
    setStatusMessage(null)
    try {
      await updateProfile({
        ...formData,
        bin_retention_days: parseInt(formData.bin_retention_days, 10) || 7,
      })
      setStatusMessage({ type: 'success', text: 'Profile, currency & bin preferences updated successfully!' })
    } catch (err) {
      setStatusMessage({ type: 'error', text: err.message })
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <p>Loading profile...</p>

  return (
    <div style={{ maxWidth: 650, margin: '0 auto' }}>
      <h1 style={{ marginBottom: '0.5rem' }}>User Profile &amp; Preferences</h1>
      <p style={{ color: 'var(--text-muted)', marginBottom: '1.5rem' }}>
        Manage your user details, preferred currency symbol, and Recycle Bin auto-delete retention period.
      </p>

      <div className="card">
        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: '1rem' }}>
            <label className="card-title">Full Name</label>
            <input
              type="text"
              required
              className="input"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
            />
          </div>

          <div style={{ marginBottom: '1rem' }}>
            <label className="card-title">Email Address</label>
            <input
              type="email"
              placeholder="user@example.com"
              className="input"
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
            />
          </div>

          <div style={{ marginBottom: '1.25rem' }}>
            <label className="card-title">Phone Number</label>
            <input
              type="tel"
              placeholder="+91 9876543210"
              className="input"
              value={formData.phone}
              onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
            />
          </div>

          {/* Currency Selection */}
          <div style={{ marginBottom: '1.5rem', borderTop: '1px solid var(--border)', paddingTop: '1.25rem' }}>
            <label className="card-title" style={{ marginBottom: '0.75rem', display: 'block' }}>
              Preferred Currency
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.75rem',
                  padding: '1rem',
                  border: formData.currency === 'INR' ? '2px solid var(--primary)' : '1px solid var(--border)',
                  borderRadius: 'var(--radius)',
                  background: formData.currency === 'INR' ? '#eef2ff' : '#fff',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="radio"
                  name="currency"
                  value="INR"
                  checked={formData.currency === 'INR'}
                  onChange={(e) => setFormData({ ...formData, currency: e.target.value })}
                />
                <div>
                  <div style={{ fontWeight: 700, fontSize: '1.1rem' }}>₹ INR (Indian Rupee)</div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Symbol: ₹</div>
                </div>
              </label>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.75rem',
                  padding: '1rem',
                  border: formData.currency === 'USD' ? '2px solid var(--primary)' : '1px solid var(--border)',
                  borderRadius: 'var(--radius)',
                  background: formData.currency === 'USD' ? '#eef2ff' : '#fff',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="radio"
                  name="currency"
                  value="USD"
                  checked={formData.currency === 'USD'}
                  onChange={(e) => setFormData({ ...formData, currency: e.target.value })}
                />
                <div>
                  <div style={{ fontWeight: 700, fontSize: '1.1rem' }}>$ USD (US Dollar)</div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Symbol: $</div>
                </div>
              </label>
            </div>
          </div>

          {/* Unified Bin Auto-Delete Retention */}
          <div style={{ marginBottom: '1.5rem', borderTop: '1px solid var(--border)', paddingTop: '1.25rem' }}>
            <label className="card-title" style={{ display: 'block', marginBottom: '0.25rem' }}>
              Recycle Bin Auto-Delete After (Days)
            </label>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: '0.75rem' }}>
              Deleted transactions, contacts, categories, accounts, settlements, and transfers stay in the Unified Bin
              and are automatically purged permanently after this many days (default: 7 days).
            </p>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <input
                type="number"
                min="1"
                max="365"
                required
                className="input"
                style={{ maxWidth: 140 }}
                value={formData.bin_retention_days}
                onChange={(e) => setFormData({ ...formData, bin_retention_days: e.target.value })}
              />
              <span style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>days (1–365)</span>
            </div>
          </div>

          {statusMessage && (
            <div
              style={{
                marginBottom: '1.25rem',
                padding: '0.75rem',
                borderRadius: '6px',
                background: statusMessage.type === 'success' ? '#d1fae5' : '#fee2e2',
                color: statusMessage.type === 'success' ? '#065f46' : '#991b1b',
                fontWeight: 500,
              }}
            >
              {statusMessage.text}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn" disabled={saving}>
              {saving ? 'Saving...' : 'Save Preferences'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
