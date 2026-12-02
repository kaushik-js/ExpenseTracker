import React, { useState, useEffect } from 'react'
import { api } from '../api/client'
import { useCurrency } from '../context/CurrencyContext'

export default function ContactManagerModal({ isOpen, onClose, onContactsUpdated }) {
  const { formatAmount } = useCurrency()
  const [persons, setPersons] = useState([])
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(false)

  const [editingPersonId, setEditingPersonId] = useState(null)
  const [formData, setFormData] = useState({ name: '', phone: '', email: '', notes: '' })
  const [modalError, setModalError] = useState(null)

  const loadPersons = () => {
    setLoading(true)
    api
      .getPersons(search)
      .then((data) => setPersons(data || []))
      .catch((err) => setModalError(err.message))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    if (isOpen) {
      setModalError(null)
      loadPersons()
    }
  }, [isOpen, search])

  if (!isOpen) return null

  const resetForm = () => {
    setEditingPersonId(null)
    setFormData({ name: '', phone: '', email: '', notes: '' })
  }

  const handleEditClick = (p) => {
    setEditingPersonId(p.person.id)
    setFormData({
      name: p.person.name || '',
      phone: p.person.phone || '',
      email: p.person.email || '',
      notes: p.person.notes || '',
    })
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setModalError(null)
    try {
      let savedPerson
      if (editingPersonId) {
        savedPerson = await api.updatePerson(editingPersonId, formData)
      } else {
        savedPerson = await api.createPerson(formData)
      }
      resetForm()
      loadPersons()
      if (onContactsUpdated) onContactsUpdated(savedPerson)
    } catch (err) {
      setModalError(err.message)
    }
  }

  const handleDelete = async (p) => {
    if (!confirm(`Delete contact "${p.person.name}"?`)) return
    setModalError(null)
    try {
      await api.deletePerson(p.person.id)
      if (editingPersonId === p.person.id) resetForm()
      loadPersons()
      if (onContactsUpdated) onContactsUpdated(null)
    } catch (err) {
      setModalError(err.message)
    }
  }

  return (
    <div className="modal-overlay" style={{ zIndex: 150 }}>
      <div className="modal-box" style={{ maxWidth: 680 }}>
        <div className="modal-header">
          <h2 className="modal-title">Manage Contacts / Profiles</h2>
          <button className="close-btn" onClick={onClose}>
            &times;
          </button>
        </div>

        {modalError && (
          <div
            style={{
              marginBottom: '0.85rem',
              padding: '0.75rem',
              borderRadius: '6px',
              background: '#fee2e2',
              border: '1px solid #fecaca',
              color: '#991b1b',
              fontSize: '0.88rem',
              fontWeight: 500,
            }}
          >
            {modalError}
          </div>
        )}

        {/* Add / Edit Form */}
        <form
          onSubmit={handleSubmit}
          style={{
            background: '#f8fafc',
            padding: '1rem',
            borderRadius: 'var(--radius)',
            border: '1px solid var(--border)',
            marginBottom: '1rem',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
            <strong style={{ fontSize: '0.9rem' }}>
              {editingPersonId ? 'Modify Contact Profile' : 'Add New Contact Profile'}
            </strong>
            {editingPersonId && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={resetForm}>
                Cancel Edit
              </button>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginBottom: '0.5rem' }}>
            <input
              type="text"
              className="input"
              placeholder="Full Name *"
              required
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
            />
            <input
              type="text"
              className="input"
              placeholder="Phone (optional)"
              value={formData.phone}
              onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
            />
            <input
              type="email"
              className="input"
              placeholder="Email (optional)"
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
            />
            <input
              type="text"
              className="input"
              placeholder="Notes (optional)"
              value={formData.notes}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-sm">
              {editingPersonId ? 'Update Contact' : '+ Add Contact'}
            </button>
          </div>
        </form>

        {/* Search & All Profiles List */}
        <div style={{ marginBottom: '0.75rem' }}>
          <input
            type="text"
            className="input"
            placeholder="Filter profiles by name, phone, or email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {loading ? (
          <p>Loading contacts...</p>
        ) : (
          <div className="table-container" style={{ maxHeight: 280, overflowY: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Phone / Email</th>
                  <th>Balance</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {persons.length === 0 ? (
                  <tr>
                    <td colSpan="4" style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                      No contacts found.
                    </td>
                  </tr>
                ) : (
                  persons.map((p) => (
                    <tr key={p.person.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{p.person.name}</div>
                        {p.person.notes && (
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{p.person.notes}</div>
                        )}
                      </td>
                      <td style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                        <div>{p.person.phone || '—'}</div>
                        <div>{p.person.email || ''}</div>
                      </td>
                      <td>
                        {p.status === 'OWES_ME' && (
                          <span className="badge badge-success">Owes {formatAmount(p.net_balance)}</span>
                        )}
                        {p.status === 'I_OWE' && (
                          <span className="badge badge-danger">You Owe {formatAmount(Math.abs(p.net_balance))}</span>
                        )}
                        {p.status === 'SETTLED' && <span className="badge badge-neutral">Settled</span>}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: '0.35rem' }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleEditClick(p)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => handleDelete(p)}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1rem' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
