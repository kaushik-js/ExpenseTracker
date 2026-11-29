import React, { useState, useEffect } from 'react'
import { api } from '../api/client'
import { useCurrency } from '../context/CurrencyContext'

export default function BankAccountsPage() {
  const { currencySymbol, formatAmount } = useCurrency()
  const [accounts, setAccounts] = useState([])
  const [transfers, setTransfers] = useState([])
  const [totalBalance, setTotalBalance] = useState(0)
  const [loading, setLoading] = useState(true)

  // Account Modal
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false)
  const [accountFormData, setAccountFormData] = useState({
    bank_name: '',
    account_number: '',
    account_type: 'SAVINGS',
    current_balance: '',
  })

  // Transfer Modal
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false)
  const [transferFormData, setTransferFormData] = useState({
    from_account_id: '',
    to_account_id: '',
    amount: '',
    transfer_at: new Date().toISOString().substring(0, 16),
    notes: '',
  })

  const loadData = () => {
    setLoading(true)
    Promise.all([api.getAccounts(), api.getTransfers()])
      .then(([accs, trs]) => {
        setAccounts(accs.items || [])
        setTotalBalance(accs.total_balance || 0)
        setTransfers(trs || [])
      })
      .catch((err) => alert(err.message))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    loadData()
  }, [])

  const handleAccountSubmit = async (e) => {
    e.preventDefault()
    try {
      await api.createAccount({
        bank_name: accountFormData.bank_name,
        account_number: accountFormData.account_number,
        account_type: accountFormData.account_type,
        current_balance: parseFloat(accountFormData.current_balance || 0),
      })
      setIsAccountModalOpen(false)
      setAccountFormData({ bank_name: '', account_number: '', account_type: 'SAVINGS', current_balance: '' })
      loadData()
    } catch (err) {
      alert(err.message)
    }
  }

  const handleDeleteAccount = async (id) => {
    if (!confirm('Are you sure you want to delete this bank profile?')) return
    try {
      await api.deleteAccount(id)
      loadData()
    } catch (err) {
      alert(err.message)
    }
  }

  const openTransferModal = () => {
    if (accounts.length < 2) {
      alert('You need at least two account profiles to make a transfer.')
      return
    }
    setTransferFormData({
      from_account_id: accounts[0]?.id || '',
      to_account_id: accounts[1]?.id || '',
      amount: '',
      transfer_at: new Date().toISOString().substring(0, 16),
      notes: '',
    })
    setIsTransferModalOpen(true)
  }

  const handleTransferSubmit = async (e) => {
    e.preventDefault()
    if (transferFormData.from_account_id === transferFormData.to_account_id) {
      alert('Source account and destination account cannot be the same.')
      return
    }
    try {
      await api.createTransfer({
        from_account_id: parseInt(transferFormData.from_account_id),
        to_account_id: parseInt(transferFormData.to_account_id),
        amount: parseFloat(transferFormData.amount),
        transfer_at: new Date(transferFormData.transfer_at).toISOString(),
        notes: transferFormData.notes || null,
      })
      setIsTransferModalOpen(false)
      loadData()
    } catch (err) {
      alert(err.message)
    }
  }

  const handleDeleteTransfer = async (id) => {
    if (!confirm('Are you sure you want to delete this transfer? Balances will be reversed.')) return
    try {
      await api.deleteTransfer(id)
      loadData()
    } catch (err) {
      alert(err.message)
    }
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
        <div>
          <h1>Bank &amp; Credit Card Profiles</h1>
          <p style={{ color: 'var(--text-muted)' }}>
            Track savings, checking, credit cards, and inter-account transfers in <strong>{currencySymbol}</strong>.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button className="btn btn-secondary" onClick={openTransferModal}>
            ⇄ Transfer Funds
          </button>
          <button className="btn" onClick={() => setIsAccountModalOpen(true)}>
            + Add Account Profile
          </button>
        </div>
      </div>

      <div className="card" style={{ marginBottom: '1.5rem', background: '#eef2ff', borderColor: '#c7d2fe' }}>
        <div className="card-title">Total Liquid &amp; Credit Net Worth</div>
        <div className="card-value" style={{ color: 'var(--primary)' }}>
          {formatAmount(totalBalance)}
        </div>
      </div>

      {loading ? (
        <p>Loading accounts...</p>
      ) : (
        <>
          <div className="grid grid-3" style={{ marginBottom: '2rem' }}>
            {accounts.map((acc) => (
              <div key={acc.id} className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <h3 style={{ fontSize: '1.1rem', fontWeight: 600 }}>{acc.bank_name}</h3>
                    <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                      {acc.account_number} &bull;{' '}
                      <span
                        className={`badge ${
                          acc.account_type === 'CREDIT_CARD' ? 'badge-warning' : 'badge-neutral'
                        }`}
                      >
                        {acc.account_type}
                      </span>
                    </p>
                  </div>
                  <button className="btn btn-danger btn-sm" onClick={() => handleDeleteAccount(acc.id)}>
                    Delete
                  </button>
                </div>
                <div style={{ marginTop: '1rem' }}>
                  <div className="card-title">
                    {acc.account_type === 'CREDIT_CARD' ? 'Current Balance / Due' : 'Current Balance'}
                  </div>
                  <div
                    style={{
                      fontSize: '1.4rem',
                      fontWeight: 700,
                      color: acc.current_balance < 0 ? 'var(--danger)' : 'inherit',
                    }}
                  >
                    {formatAmount(acc.current_balance)}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Transfers History Table */}
          <div className="card">
            <h2 style={{ fontSize: '1.1rem', marginBottom: '0.75rem' }}>Inter-Account Transfer History</h2>
            <div className="table-container">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>From Account</th>
                    <th>To Account</th>
                    <th>Amount</th>
                    <th>Notes</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {transfers.length === 0 ? (
                    <tr>
                      <td colSpan="6" style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                        No transfers recorded yet.
                      </td>
                    </tr>
                  ) : (
                    transfers.map((tr) => (
                      <tr key={tr.id}>
                        <td>{tr.transfer_at.substring(0, 10)}</td>
                        <td style={{ fontWeight: 600, color: 'var(--danger)' }}>{tr.from_account_name}</td>
                        <td style={{ fontWeight: 600, color: 'var(--success)' }}>{tr.to_account_name}</td>
                        <td style={{ fontWeight: 700 }}>{formatAmount(tr.amount)}</td>
                        <td style={{ color: 'var(--text-muted)' }}>{tr.notes || '—'}</td>
                        <td>
                          <button
                            className="btn btn-danger btn-sm"
                            onClick={() => handleDeleteTransfer(tr.id)}
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Account Modal */}
      {isAccountModalOpen && (
        <div className="modal-overlay">
          <div className="modal-box">
            <div className="modal-header">
              <h2 className="modal-title">New Account Profile</h2>
              <button className="close-btn" onClick={() => setIsAccountModalOpen(false)}>
                &times;
              </button>
            </div>
            <form onSubmit={handleAccountSubmit}>
              <div style={{ marginBottom: '0.75rem' }}>
                <label className="card-title">Provider / Bank / Card Name</label>
                <input
                  type="text"
                  placeholder="e.g., Chase, SBI, Amex Gold, Cash"
                  className="input"
                  required
                  value={accountFormData.bank_name}
                  onChange={(e) => setAccountFormData({ ...accountFormData, bank_name: e.target.value })}
                />
              </div>

              <div style={{ marginBottom: '0.75rem' }}>
                <label className="card-title">Account Number / Mask</label>
                <input
                  type="text"
                  placeholder="e.g., XXXX1234 or CC-4321"
                  className="input"
                  required
                  value={accountFormData.account_number}
                  onChange={(e) => setAccountFormData({ ...accountFormData, account_number: e.target.value })}
                />
              </div>

              <div style={{ marginBottom: '0.75rem' }}>
                <label className="card-title">Account Type</label>
                <select
                  className="select"
                  value={accountFormData.account_type}
                  onChange={(e) => setAccountFormData({ ...accountFormData, account_type: e.target.value })}
                >
                  <option value="SAVINGS">SAVINGS</option>
                  <option value="CHECKING">CHECKING</option>
                  <option value="CREDIT_CARD">CREDIT_CARD</option>
                  <option value="CASH">CASH</option>
                  <option value="WALLET">WALLET</option>
                </select>
              </div>

              <div style={{ marginBottom: '1.25rem' }}>
                <label className="card-title">Initial Amount / Balance ({currencySymbol})</label>
                <input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  className="input"
                  required
                  value={accountFormData.current_balance}
                  onChange={(e) => setAccountFormData({ ...accountFormData, current_balance: e.target.value })}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setIsAccountModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn">
                  Save Account Profile
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Transfer Modal */}
      {isTransferModalOpen && (
        <div className="modal-overlay">
          <div className="modal-box">
            <div className="modal-header">
              <h2 className="modal-title">Transfer Funds Between Accounts</h2>
              <button className="close-btn" onClick={() => setIsTransferModalOpen(false)}>
                &times;
              </button>
            </div>
            <form onSubmit={handleTransferSubmit}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.75rem' }}>
                <div>
                  <label className="card-title">From Account</label>
                  <select
                    className="select"
                    value={transferFormData.from_account_id}
                    onChange={(e) => setTransferFormData({ ...transferFormData, from_account_id: e.target.value })}
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.bank_name} ({formatAmount(a.current_balance)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="card-title">To Account</label>
                  <select
                    className="select"
                    value={transferFormData.to_account_id}
                    onChange={(e) => setTransferFormData({ ...transferFormData, to_account_id: e.target.value })}
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.bank_name} ({formatAmount(a.current_balance)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.75rem' }}>
                <div>
                  <label className="card-title">Transfer Amount ({currencySymbol})</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    className="input"
                    value={transferFormData.amount}
                    onChange={(e) => setTransferFormData({ ...transferFormData, amount: e.target.value })}
                  />
                </div>
                <div>
                  <label className="card-title">Date &amp; Time</label>
                  <input
                    type="datetime-local"
                    required
                    className="input"
                    value={transferFormData.transfer_at}
                    onChange={(e) => setTransferFormData({ ...transferFormData, transfer_at: e.target.value })}
                  />
                </div>
              </div>

              <div style={{ marginBottom: '1.25rem' }}>
                <label className="card-title">Notes / Description (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g., Credit card bill payment / ATM withdrawal"
                  className="input"
                  value={transferFormData.notes}
                  onChange={(e) => setTransferFormData({ ...transferFormData, notes: e.target.value })}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setIsTransferModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-success">
                  Complete Transfer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
