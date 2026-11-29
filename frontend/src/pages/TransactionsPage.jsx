import React, { useState, useEffect } from 'react'
import { api } from '../api/client'
import { useCurrency } from '../context/CurrencyContext'
import TransactionModal from '../components/TransactionModal'

export default function TransactionsPage() {
  const { currencySymbol, formatAmount } = useCurrency()
  const [transactions, setTransactions] = useState([])
  const [loading, setLoading] = useState(true)

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingTx, setEditingTx] = useState(null)

  const loadData = () => {
    setLoading(true)
    api
      .getTransactions({ limit: 100 })
      .then((txs) => {
        setTransactions(txs.items || [])
      })
      .catch((err) => alert(err.message))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    loadData()
  }, [])

  const openCreateModal = () => {
    setEditingTx(null)
    setIsModalOpen(true)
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
        <div>
          <h1>Expense &amp; Income Transactions</h1>
          <p style={{ color: 'var(--text-muted)' }}>
            All amounts displayed in <strong>{currencySymbol}</strong>.
          </p>
        </div>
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
                <th>Account</th>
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
                    <td style={{ fontWeight: 500 }}>{tx.description}</td>
                    <td>
                      <span className="badge badge-neutral">{tx.category_name}</span>
                    </td>
                    <td>{tx.paid_by_person_name || 'Self'}</td>
                    <td>{tx.bank_name || '—'}</td>
                    <td style={{ fontWeight: 600, color: tx.type === 'INCOME' ? 'var(--success)' : 'inherit' }}>
                      {tx.type === 'INCOME' ? '+' : '-'}{formatAmount(tx.amount)}
                    </td>
                    <td>{formatAmount(tx.my_share_amount)}</td>
                    <td>
                      {tx.splits.length > 0
                        ? tx.splits.map((s) => `${s.person_name}: ${formatAmount(s.share_amount)}`).join(', ')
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
      <TransactionModal
        isOpen={isModalOpen}
        initialData={editingTx}
        onClose={() => setIsModalOpen(false)}
        onSuccess={loadData}
      />
    </div>
  )
}
