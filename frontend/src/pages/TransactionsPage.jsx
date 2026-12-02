import React, { useState, useEffect } from 'react'
import { api } from '../api/client'
import { useCurrency } from '../context/CurrencyContext'
import TransactionModal from '../components/TransactionModal'
import TransactionTable from '../components/TransactionTable'

export default function TransactionsPage() {
  const { currencySymbol } = useCurrency()
  const [categories, setCategories] = useState([])
  const [accounts, setAccounts] = useState([])
  const [persons, setPersons] = useState([])
  const [refreshTrigger, setRefreshTrigger] = useState(0)

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingTx, setEditingTx] = useState(null)

  const loadMetadata = () => {
    Promise.all([api.getCategories(), api.getAccounts(), api.getPersons()])
      .then(([cats, accs, pers]) => {
        setCategories(cats || [])
        setAccounts(accs.items || [])
        setPersons(pers || [])
      })
      .catch((err) => console.error(err))
  }

  useEffect(() => {
    loadMetadata()
  }, [])

  const openCreateModal = () => {
    setEditingTx(null)
    setIsModalOpen(true)
  }

  const openEditModal = (tx) => {
    setEditingTx(tx)
    setIsModalOpen(true)
  }

  const handleSuccess = () => {
    loadMetadata()
    setRefreshTrigger((n) => n + 1)
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
        <div>
          <h1>Expense &amp; Income Transactions</h1>
          <p style={{ color: 'var(--text-muted)' }}>
            All amounts displayed in <strong>{currencySymbol}</strong>. Click any column header to sort or use the row below headers to filter.
          </p>
        </div>
        <button className="btn" onClick={openCreateModal}>
          + Add Transaction
        </button>
      </div>

      <div className="card">
        <TransactionTable
          categories={categories}
          accounts={accounts}
          persons={persons}
          onEdit={openEditModal}
          onDeleted={loadMetadata}
          refreshTrigger={refreshTrigger}
          pageSize={50}
        />
      </div>

      {/* Transaction Modal */}
      <TransactionModal
        isOpen={isModalOpen}
        initialData={editingTx}
        onClose={() => setIsModalOpen(false)}
        onSuccess={handleSuccess}
      />
    </div>
  )
}
