import React, { useState, useEffect } from 'react'
import { api } from '../api/client'

export default function TransactionsPage() {
  const [transactions, setTransactions] = useState([])
  const [categories, setCategories] = useState([])
  const [accounts, setAccounts] = useState([])
  const [persons, setPersons] = useState([])
  const [loading, setLoading] = useState(true)

  // Form Modal state
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingTxId, setEditingTxId] = useState(null)
  const [formData, setFormData] = useState({
    type: 'EXPENSE',
    amount: '',
    my_share_amount: '',
    description: '',
    transaction_at: new Date().toISOString().substring(0, 16),
    category_id: '',
    bank_account_id: '',
    paid_by_person_id: '',
    splits: [],
  })

  const loadData = () => {
    setLoading(true)
    Promise.all([
      api.getTransactions({ limit: 100 }),
      api.getCategories(),
      api.getAccounts(),
      api.getPersons(),
    ])
      .then(([txs, cats, accs, pers]) => {
        setTransactions(txs.items || [])
        setCategories(cats || [])
        setAccounts(accs.items || [])
        setPersons(pers || [])
      })
      .catch((err) => alert(err.message))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    loadData()
  }, [])

  const openCreateModal = () => {
    setEditingTxId(null)
    setFormData({
      type: 'EXPENSE',
      amount: '',
      my_share_amount: '',
      description: '',
      transaction_at: new Date().toISOString().substring(0, 16),
      category_id: categories[0]?.id || '',
      bank_account_id: '',
      paid_by_person_id: '',
      splits: [],
    })
    setIsModalOpen(true)
  }

  const handleAddSplit = () => {
    if (persons.length === 0) {
      alert('Please add at least one person in the Persons & Splits section first.')
      return
    }
    const unusedPerson = persons.find((p) => !formData.splits.some((s) => s.person_id === p.person.id))
    if (!unusedPerson) {
      alert('All saved persons are already added to splits.')
      return
    }
    setFormData((prev) => ({
      ...prev,
      splits: [...prev.splits, { person_id: unusedPerson.person.id, share_amount: '' }],
    }))
  }

  const handleRemoveSplit = (index) => {
    setFormData((prev) => ({
      ...prev,
      splits: prev.splits.filter((_, i) => i !== index),
    }))
  }

  const handleSplitChange = (index, field, value) => {
    setFormData((prev) => {
      const updated = [...prev.splits]
      updated[index][field] = field === 'person_id' ? parseInt(value) : value
      return { ...prev, splits: updated }
    })
  }

  const handleSplitEqually = () => {
    const total = parseFloat(formData.amount)
    if (!total || total <= 0) {
      alert('Please enter a valid total amount first.')
      return
    }
    const count = 1 + formData.splits.length
    const equalShare = (total / count).toFixed(2)
    const myShare = (total - equalShare * formData.splits.length).toFixed(2)

    setFormData((prev) => ({
      ...prev,
      my_share_amount: myShare,
      splits: prev.splits.map((s) => ({ ...s, share_amount: equalShare })),
    }))
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    try {
      const payload = {
        type: formData.type,
        amount: parseFloat(formData.amount),
        my_share_amount: parseFloat(formData.my_share_amount),
        description: formData.description,
        transaction_at: new Date(formData.transaction_at).toISOString(),
        category_id: parseInt(formData.category_id),
        bank_account_id: formData.bank_account_id ? parseInt(formData.bank_account_id) : null,
        paid_by_person_id: formData.paid_by_person_id ? parseInt(formData.paid_by_person_id) : null,
        splits: formData.splits.map((s) => ({
          person_id: parseInt(s.person_id),
          share_amount: parseFloat(s.share_amount),
        })),
      }

      if (editingTxId) {
        await api.updateTransaction(editingTxId, payload)
      } else {
        await api.createTransaction(payload)
      }

      setIsModalOpen(false)
      loadData()
    } catch (err) {
      alert(err.message)
    }
  }

  const handleDelete = async (id) => {
    if (!confirm('Are you sure you want to delete this transaction? Bank balances will be reversed.')) return
    try {
      await api.deleteTransaction(id)
      loadData()
    } catch (err) {
      alert(err.message)
    }
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
        <h1>Expense &amp; Income Transactions</h1>
        <button className="btn" onClick={openCreateModal}>
          + Add Transaction
        </button>
      </div>

      {loading ? (
        <p>Loading transactions...</p>
      ) : (
        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Description</th>
                <th>Category</th>
                <th>Paid By</th>
                <th>Bank Account</th>
                <th>Total</th>
                <th>My Share</th>
                <th>Splits</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {transactions.length === 0 ? (
                <tr>
                  <td colSpan="9" style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                    No transactions yet. Click "+ Add Transaction" to create one.
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => (
                  <tr key={tx.id}>
                    <td>{tx.transaction_at.substring(0, 10)}</td>
                    <td>{tx.description}</td>
                    <td>
                      <span className="badge badge-neutral">{tx.category_name}</span>
                    </td>
                    <td>{tx.paid_by_person_name || 'Self'}</td>
                    <td>{tx.bank_name || '—'}</td>
                    <td style={{ fontWeight: 600, color: tx.type === 'INCOME' ? 'var(--success)' : 'inherit' }}>
                      {tx.type === 'INCOME' ? '+' : '-'}${tx.amount.toFixed(2)}
                    </td>
                    <td>${tx.my_share_amount.toFixed(2)}</td>
                    <td>
                      {tx.splits.length > 0
                        ? tx.splits.map((s) => `${s.person_name}: $${s.share_amount.toFixed(2)}`).join(', ')
                        : 'None'}
                    </td>
                    <td>
                      <button className="btn btn-danger btn-sm" onClick={() => handleDelete(tx.id)}>
                        Delete
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Transaction Modal */}
      {isModalOpen && (
        <div className="modal-overlay">
          <div className="modal-box">
            <div className="modal-header">
              <h2 className="modal-title">Record Transaction</h2>
              <button className="close-btn" onClick={() => setIsModalOpen(false)}>
                &times;
              </button>
            </div>
            <form onSubmit={handleSubmit}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.75rem' }}>
                <div>
                  <label className="card-title">Type</label>
                  <select
                    className="select"
                    value={formData.type}
                    onChange={(e) => setFormData({ ...formData, type: e.target.value })}
                  >
                    <option value="EXPENSE">EXPENSE</option>
                    <option value="INCOME">INCOME</option>
                  </select>
                </div>
                <div>
                  <label className="card-title">Category</label>
                  <select
                    className="select"
                    value={formData.category_id}
                    required
                    onChange={(e) => setFormData({ ...formData, category_id: e.target.value })}
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.75rem' }}>
                <div>
                  <label className="card-title">Total Amount ($)</label>
                  <input
                    type="number"
                    step="0.01"
                    className="input"
                    required
                    value={formData.amount}
                    onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
                  />
                </div>
                <div>
                  <label className="card-title">My Share ($)</label>
                  <input
                    type="number"
                    step="0.01"
                    className="input"
                    required
                    value={formData.my_share_amount}
                    onChange={(e) => setFormData({ ...formData, my_share_amount: e.target.value })}
                  />
                </div>
              </div>

              <div style={{ marginBottom: '0.75rem' }}>
                <label className="card-title">Description</label>
                <input
                  type="text"
                  className="input"
                  required
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.75rem' }}>
                <div>
                  <label className="card-title">Date &amp; Time</label>
                  <input
                    type="datetime-local"
                    className="input"
                    required
                    value={formData.transaction_at}
                    onChange={(e) => setFormData({ ...formData, transaction_at: e.target.value })}
                  />
                </div>
                <div>
                  <label className="card-title">Bank Profile</label>
                  <select
                    className="select"
                    value={formData.bank_account_id}
                    onChange={(e) => setFormData({ ...formData, bank_account_id: e.target.value })}
                  >
                    <option value="">No bank link</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.bank_name} (${a.current_balance})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div style={{ marginBottom: '0.75rem' }}>
                <label className="card-title">Paid By</label>
                <select
                  className="select"
                  value={formData.paid_by_person_id}
                  onChange={(e) => setFormData({ ...formData, paid_by_person_id: e.target.value })}
                >
                  <option value="">Self (I paid)</option>
                  {persons.map((p) => (
                    <option key={p.person.id} value={p.person.id}>
                      {p.person.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Splits Section */}
              <div style={{ borderTop: '1px solid var(--border)', paddingTop: '0.75rem', marginTop: '1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                  <label className="card-title" style={{ margin: 0 }}>
                    Split With Others
                  </label>
                  <div>
                    {formData.splits.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ marginRight: '0.5rem' }}
                        onClick={handleSplitEqually}
                      >
                        Split Equally
                      </button>
                    )}
                    <button type="button" className="btn btn-secondary btn-sm" onClick={handleAddSplit}>
                      + Add Person
                    </button>
                  </div>
                </div>

                {formData.splits.map((split, idx) => (
                  <div key={idx} style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
                    <select
                      className="select"
                      style={{ flex: 2 }}
                      value={split.person_id}
                      onChange={(e) => handleSplitChange(idx, 'person_id', e.target.value)}
                    >
                      {persons.map((p) => (
                        <option key={p.person.id} value={p.person.id}>
                          {p.person.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="Share ($)"
                      className="input"
                      style={{ flex: 1 }}
                      value={split.share_amount}
                      onChange={(e) => handleSplitChange(idx, 'share_amount', e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => handleRemoveSplit(idx)}
                    >
                      &times;
                    </button>
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '1.25rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setIsModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn">
                  Save Transaction
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
