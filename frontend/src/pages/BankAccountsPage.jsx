import React, { useState, useEffect } from 'react'
import { api } from '../api/client'

export default function BankAccountsPage() {
  const [accounts, setAccounts] = useState([])
  const [totalBalance, setTotalBalance] = useState(0)
  const [loading, setLoading] = useState(true)

  const [isModalOpen, setIsModalOpen] = useState(false)
  const [formData, setFormData] = useState({
    bank_name: '',
    account_number: '',
    account_type: 'SAVINGS',
    current_balance: '',
  })

  const loadAccounts = () => {
    setLoading(true)
    api
      .getAccounts()
      .then((data) => {
        setAccounts(data.items || [])
        setTotalBalance(data.total_balance || 0)
      })
      .catch((err) => alert(err.message))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    loadAccounts()
  }, [])

  const handleSubmit = async (e) => {
    e.preventDefault()
    try {
      await api.createAccount({
        bank_name: formData.bank_name,
        account_number: formData.account_number,
        account_type: formData.account_type,
        current_balance: parseFloat(formData.current_balance || 0),
      })
      setIsModalOpen(false)
      setFormData({ bank_name: '', account_number: '', account_type: 'SAVINGS', current_balance: '' })
      loadAccounts()
    } catch (err) {
      alert(err.message)
    }
  }

  const handleDelete = async (id) => {
    if (!confirm('Are you sure you want to delete this bank profile?')) return
    try {
      await api.deleteAccount(id)
      loadAccounts()
    } catch (err) {
      alert(err.message)
    }
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
        <div>
          <h1>Bank Account Profiles</h1>
          <p style={{ color: 'var(--text-muted)' }}>
            Unlinked manual profiles for tracking cash &amp; bank accounts.
          </p>
        </div>
        <button className="btn" onClick={() => setIsModalOpen(true)}>
          + Add Bank Profile
        </button>
      </div>

      <div className="card" style={{ marginBottom: '1.5rem', background: '#eef2ff', borderColor: '#c7d2fe' }}>
        <div className="card-title">Total Bank Net Worth</div>
        <div className="card-value" style={{ color: 'var(--primary)' }}>
          ${totalBalance.toFixed(2)}
        </div>
      </div>

      {loading ? (
        <p>Loading accounts...</p>
      ) : (
        <div className="grid grid-3">
          {accounts.map((acc) => (
            <div key={acc.id} className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <h3 style={{ fontSize: '1.1rem', fontWeight: 600 }}>{acc.bank_name}</h3>
                  <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                    {acc.account_number} &bull; {acc.account_type}
                  </p>
                </div>
                <button className="btn btn-danger btn-sm" onClick={() => handleDelete(acc.id)}>
                  Delete
                </button>
              </div>
              <div style={{ marginTop: '1rem' }}>
                <div className="card-title">Current Balance</div>
                <div style={{ fontSize: '1.4rem', fontWeight: 700 }}>
                  ${acc.current_balance.toFixed(2)}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal */}
      {isModalOpen && (
        <div className="modal-overlay">
          <div className="modal-box">
            <div className="modal-header">
              <h2 className="modal-title">New Bank Profile</h2>
              <button className="close-btn" onClick={() => setIsModalOpen(false)}>
                &times;
              </button>
            </div>
            <form onSubmit={handleSubmit}>
              <div style={{ marginBottom: '0.75rem' }}>
                <label className="card-title">Bank / Provider Name</label>
                <input
                  type="text"
                  placeholder="e.g., Chase, SBI, PayPal"
                  className="input"
                  required
                  value={formData.bank_name}
                  onChange={(e) => setFormData({ ...formData, bank_name: e.target.value })}
                />
              </div>

              <div style={{ marginBottom: '0.75rem' }}>
                <label className="card-title">Account Number / Mask</label>
                <input
                  type="text"
                  placeholder="e.g., XXXX1234 or Checking-01"
                  className="input"
                  required
                  value={formData.account_number}
                  onChange={(e) => setFormData({ ...formData, account_number: e.target.value })}
                />
              </div>

              <div style={{ marginBottom: '0.75rem' }}>
                <label className="card-title">Account Type</label>
                <select
                  className="select"
                  value={formData.account_type}
                  onChange={(e) => setFormData({ ...formData, account_type: e.target.value })}
                >
                  <option value="SAVINGS">SAVINGS</option>
                  <option value="CHECKING">CHECKING</option>
                  <option value="CASH">CASH</option>
                  <option value="WALLET">WALLET</option>
                </select>
              </div>

              <div style={{ marginBottom: '1.25rem' }}>
                <label className="card-title">Current Balance ($)</label>
                <input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  className="input"
                  required
                  value={formData.current_balance}
                  onChange={(e) => setFormData({ ...formData, current_balance: e.target.value })}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setIsModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn">
                  Save Profile
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
