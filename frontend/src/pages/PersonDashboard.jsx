import React, { useState, useEffect } from 'react'
import { api } from '../api/client'
import { useCurrency } from '../context/CurrencyContext'

export default function PersonDashboard() {
  const { currencySymbol, formatAmount } = useCurrency()
  const [persons, setPersons] = useState([])
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedPersonId, setSelectedPersonId] = useState(null)
  const [personDashboard, setPersonDashboard] = useState(null)
  const [accounts, setAccounts] = useState([])
  const [loading, setLoading] = useState(true)

  // Add / Edit Person Modal
  const [isPersonModalOpen, setIsPersonModalOpen] = useState(false)
  const [editingPersonId, setEditingPersonId] = useState(null)
  const [personFormData, setPersonFormData] = useState({ name: '', phone: '', email: '', notes: '' })

  // Settlement Modal
  const [isSettleModalOpen, setIsSettleModalOpen] = useState(false)
  const [settleMode, setSettleMode] = useState('FULL')
  const [customAmount, setCustomAmount] = useState('')
  const [settleBankId, setSettleBankId] = useState('')
  const [settleNote, setSettleNote] = useState('')

  const loadPersons = () => {
    setLoading(true)
    api
      .getPersons(searchQuery)
      .then((data) => setPersons(data || []))
      .catch((err) => alert(err.message))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    api.getAccounts().then((accs) => setAccounts(accs.items || []))
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => {
      loadPersons()
    }, 250)
    return () => clearTimeout(timer)
  }, [searchQuery])

  const selectPerson = (id) => {
    setSelectedPersonId(id)
    api
      .getPersonDashboard(id)
      .then((data) => setPersonDashboard(data))
      .catch((err) => alert(err.message))
  }

  const openCreatePersonModal = () => {
    setEditingPersonId(null)
    setPersonFormData({ name: '', phone: '', email: '', notes: '' })
    setIsPersonModalOpen(true)
  }

  const openEditPersonModal = (e, personObj) => {
    e.stopPropagation()
    setEditingPersonId(personObj.id)
    setPersonFormData({
      name: personObj.name || '',
      phone: personObj.phone || '',
      email: personObj.email || '',
      notes: personObj.notes || '',
    })
    setIsPersonModalOpen(true)
  }

  const handlePersonSubmit = async (e) => {
    e.preventDefault()
    try {
      if (editingPersonId) {
        await api.updatePerson(editingPersonId, personFormData)
        if (selectedPersonId === editingPersonId) {
          selectPerson(editingPersonId)
        }
      } else {
        await api.createPerson(personFormData)
      }
      setIsPersonModalOpen(false)
      setPersonFormData({ name: '', phone: '', email: '', notes: '' })
      setEditingPersonId(null)
      loadPersons()
    } catch (err) {
      alert(err.message)
    }
  }

  const handleDeletePerson = async (e, personObj) => {
    e.stopPropagation()
    if (!confirm(`Delete contact "${personObj.name}"?`)) return
    try {
      await api.deletePerson(personObj.id)
      if (selectedPersonId === personObj.id) {
        setSelectedPersonId(null)
        setPersonDashboard(null)
      }
      loadPersons()
    } catch (err) {
      alert(err.message)
    }
  }

  const handleOpenSettleModal = (mode) => {
    setSettleMode(mode)
    const net = Math.abs(personDashboard?.summary?.net_balance || 0)
    setCustomAmount(mode === 'FULL' ? net.toFixed(2) : '')
    setSettleBankId(accounts[0]?.id || '')
    setSettleNote('')
    setIsSettleModalOpen(true)
  }

  const handleSettleSubmit = async (e) => {
    e.preventDefault()
    try {
      const payload = {
        person_id: selectedPersonId,
        mode: settleMode,
        bank_account_id: settleBankId ? parseInt(settleBankId) : null,
        note: settleNote || null,
      }
      if (settleMode === 'CUSTOM') {
        payload.amount = parseFloat(customAmount)
      }
      await api.createSettlement(payload)
      setIsSettleModalOpen(false)
      selectPerson(selectedPersonId)
      loadPersons()
    } catch (err) {
      alert(err.message)
    }
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Persons &amp; Split Tracking</h1>
          <p style={{ color: 'var(--text-muted)' }}>
            Manage contacts, track who owes whom, and settle balances in <strong>{currencySymbol}</strong>.
          </p>
        </div>
        <div className="page-header-actions">
          <button className="btn" onClick={openCreatePersonModal}>
            + Add Contact
          </button>
        </div>
      </div>

      <div className="grid grid-2">
        {/* Left Column: Person Search & List */}
        <div>
          <div className="card" style={{ marginBottom: '1rem' }}>
            <input
              type="text"
              placeholder="Search person by name, phone, or email..."
              className="input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {loading ? (
            <p>Loading contacts...</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {persons.map((p) => {
                const isSelected = selectedPersonId === p.person.id
                const net = p.net_balance
                return (
                  <div
                    key={p.person.id}
                    className="card"
                    style={{
                      cursor: 'pointer',
                      borderColor: isSelected ? 'var(--primary)' : 'var(--border)',
                      boxShadow: isSelected ? '0 0 0 2px rgba(79,70,229,0.2)' : 'none',
                    }}
                    onClick={() => selectPerson(p.person.id)}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                      <div>
                        <h3 style={{ fontSize: '1rem', fontWeight: 600 }}>{p.person.name}</h3>
                        {p.person.phone && (
                          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{p.person.phone}</p>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                        {p.status === 'OWES_ME' && (
                          <span className="badge badge-success">Owes Me: {formatAmount(net)}</span>
                        )}
                        {p.status === 'I_OWE' && (
                          <span className="badge badge-danger">I Owe: {formatAmount(Math.abs(net))}</span>
                        )}
                        {p.status === 'SETTLED' && (
                          <span className="badge badge-neutral">Settled ({formatAmount(0)})</span>
                        )}
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={(e) => openEditPersonModal(e, p.person)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={(e) => handleDeletePerson(e, p.person)}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Right Column: Person Dashboard & Ledger */}
        <div>
          {personDashboard ? (
            <div>
              {/* Summary Card */}
              <div className="card" style={{ marginBottom: '1.25rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem' }}>
                  <div>
                    <h2 style={{ fontSize: '1.25rem' }}>{personDashboard.person.name}'s Dashboard</h2>
                    <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                      Shared transactions &amp; settlements
                    </p>
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    {personDashboard.summary.net_balance !== 0 && (
                      <>
                        <button
                          className="btn btn-success btn-sm"
                          onClick={() => handleOpenSettleModal('FULL')}
                        >
                          Mark Settled
                        </button>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleOpenSettleModal('CUSTOM')}
                        >
                          Custom Settle
                        </button>
                      </>
                    )}
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={(e) => openEditPersonModal(e, personDashboard.person)}
                    >
                      Edit Profile
                    </button>
                  </div>
                </div>

                <div className="grid grid-3" style={{ marginTop: '1rem' }}>
                  <div style={{ background: '#f8fafc', padding: '0.75rem', borderRadius: 6 }}>
                    <div className="card-title">They Owe Me</div>
                    <div style={{ fontWeight: 700, color: 'var(--success)' }}>
                      {formatAmount(personDashboard.summary.total_they_owe_me)}
                    </div>
                  </div>
                  <div style={{ background: '#f8fafc', padding: '0.75rem', borderRadius: 6 }}>
                    <div className="card-title">I Owe Them</div>
                    <div style={{ fontWeight: 700, color: 'var(--danger)' }}>
                      {formatAmount(personDashboard.summary.total_i_owe_them)}
                    </div>
                  </div>
                  <div style={{ background: '#f8fafc', padding: '0.75rem', borderRadius: 6 }}>
                    <div className="card-title">Net Balance</div>
                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: '1.1rem',
                        color:
                          personDashboard.summary.net_balance > 0
                            ? 'var(--success)'
                            : personDashboard.summary.net_balance < 0
                            ? 'var(--danger)'
                            : 'inherit',
                      }}
                    >
                      {personDashboard.summary.net_balance > 0
                        ? `Owes you ${formatAmount(personDashboard.summary.net_balance)}`
                        : personDashboard.summary.net_balance < 0
                        ? `You owe ${formatAmount(Math.abs(personDashboard.summary.net_balance))}`
                        : `Settled (${formatAmount(0)})`}
                    </div>
                  </div>
                </div>
              </div>

              {/* Chronological Ledger Table */}
              <div className="card">
                <h3 style={{ fontSize: '1rem', marginBottom: '0.75rem' }}>Chronological Ledger</h3>
                <div className="table-container">
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Type</th>
                        <th>Description</th>
                        <th>Total</th>
                        <th>Their Share / Settle</th>
                      </tr>
                    </thead>
                    <tbody>
                      {personDashboard.ledger.length === 0 ? (
                        <tr>
                          <td colSpan="5" style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                            No transactions or settlements found.
                          </td>
                        </tr>
                      ) : (
                        personDashboard.ledger.map((entry, idx) => (
                          <tr key={idx}>
                            <td>{entry.timestamp.substring(0, 10)}</td>
                            <td>
                              <span
                                className={`badge ${
                                  entry.entry_type === 'TRANSACTION' ? 'badge-neutral' : 'badge-success'
                                }`}
                              >
                                {entry.entry_type}
                              </span>
                            </td>
                            <td>{entry.description}</td>
                            <td>{formatAmount(entry.total_amount)}</td>
                            <td style={{ fontWeight: 600 }}>
                              {entry.entry_type === 'TRANSACTION'
                                ? formatAmount(entry.person_share)
                                : formatAmount(entry.settlement_amount)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : (
            <div className="card" style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-muted)' }}>
              Select a contact from the list to view their detailed transaction ledger and settlements.
            </div>
          )}
        </div>
      </div>

      {/* Add / Edit Person Modal */}
      {isPersonModalOpen && (
        <div className="modal-overlay">
          <div className="modal-box">
            <div className="modal-header">
              <h2 className="modal-title">{editingPersonId ? 'Modify Contact' : 'Add Contact'}</h2>
              <button className="close-btn" onClick={() => setIsPersonModalOpen(false)}>
                &times;
              </button>
            </div>
            <form onSubmit={handlePersonSubmit}>
              <div style={{ marginBottom: '0.75rem' }}>
                <label className="card-title">Full Name</label>
                <input
                  type="text"
                  className="input"
                  required
                  value={personFormData.name}
                  onChange={(e) => setPersonFormData({ ...personFormData, name: e.target.value })}
                />
              </div>
              <div style={{ marginBottom: '0.75rem' }}>
                <label className="card-title">Phone (Optional)</label>
                <input
                  type="text"
                  className="input"
                  value={personFormData.phone}
                  onChange={(e) => setPersonFormData({ ...personFormData, phone: e.target.value })}
                />
              </div>
              <div style={{ marginBottom: '0.75rem' }}>
                <label className="card-title">Email (Optional)</label>
                <input
                  type="email"
                  className="input"
                  value={personFormData.email}
                  onChange={(e) => setPersonFormData({ ...personFormData, email: e.target.value })}
                />
              </div>
              <div style={{ marginBottom: '1.25rem' }}>
                <label className="card-title">Notes</label>
                <input
                  type="text"
                  className="input"
                  value={personFormData.notes}
                  onChange={(e) => setPersonFormData({ ...personFormData, notes: e.target.value })}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setIsPersonModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn">
                  {editingPersonId ? 'Save Changes' : 'Save Contact'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Settle Modal */}
      {isSettleModalOpen && (
        <div className="modal-overlay">
          <div className="modal-box">
            <div className="modal-header">
              <h2 className="modal-title">
                {settleMode === 'FULL' ? 'Mark as Settled (Full)' : 'Custom Amount Settlement'}
              </h2>
              <button className="close-btn" onClick={() => setIsSettleModalOpen(false)}>
                &times;
              </button>
            </div>
            <form onSubmit={handleSettleSubmit}>
              <p style={{ marginBottom: '1rem', color: 'var(--text-muted)' }}>
                Max settlement allowed is the current owing amount:{' '}
                <strong>{formatAmount(Math.abs(personDashboard?.summary?.net_balance || 0))}</strong>.
              </p>

              {settleMode === 'CUSTOM' && (
                <div style={{ marginBottom: '0.75rem' }}>
                  <label className="card-title">Settlement Amount ({currencySymbol})</label>
                  <input
                    type="number"
                    step="0.01"
                    className="input"
                    required
                    max={Math.abs(personDashboard?.summary?.net_balance || 0)}
                    value={customAmount}
                    onChange={(e) => setCustomAmount(e.target.value)}
                  />
                </div>
              )}

              <div style={{ marginBottom: '0.75rem' }}>
                <label className="card-title">Deposit / Withdraw Account (Optional)</label>
                <select
                  className="select"
                  value={settleBankId}
                  onChange={(e) => setSettleBankId(e.target.value)}
                >
                  <option value="">No bank update</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.bank_name} ({formatAmount(a.current_balance)})
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ marginBottom: '1.25rem' }}>
                <label className="card-title">Settlement Note (Optional)</label>
                <input
                  type="text"
                  className="input"
                  placeholder="e.g., UPI transfer / Cash / GPay"
                  value={settleNote}
                  onChange={(e) => setSettleNote(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setIsSettleModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-success">
                  Confirm Settlement
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
