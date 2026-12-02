import React, { useState, useEffect } from 'react'
import { api } from '../api/client'
import { useCurrency } from '../context/CurrencyContext'
import ContactManagerModal from './ContactManagerModal'

function toLocalDateTimeInput(isoStr) {
  const date = isoStr ? new Date(isoStr) : new Date()
  if (Number.isNaN(date.getTime())) {
    return new Date().toISOString().substring(0, 16)
  }
  const offsetMs = date.getTimezoneOffset() * 60000
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16)
}

export default function TransactionModal({ isOpen, onClose, onSuccess, initialData = null }) {
  const { currencySymbol } = useCurrency()
  const [categories, setCategories] = useState([])
  const [accounts, setAccounts] = useState([])
  const [persons, setPersons] = useState([])

  // Inline Quick Add Contact state
  const [showQuickAddContact, setShowQuickAddContact] = useState(false)
  const [quickContact, setQuickContact] = useState({ name: '', phone: '', email: '', target: 'SPLIT' })
  const [isContactManagerOpen, setIsContactManagerOpen] = useState(false)
  const [formError, setFormError] = useState(null)

  const [formData, setFormData] = useState({
    type: 'EXPENSE',
    amount: '',
    my_share_amount: '',
    description: '',
    transaction_at: toLocalDateTimeInput(),
    category_id: '',
    bank_account_id: '',
    paid_by_person_id: '',
    splits: [],
  })

  const refreshPersons = async () => {
    const pers = await api.getPersons()
    setPersons(pers || [])
    return pers || []
  }

  useEffect(() => {
    if (isOpen) {
      setShowQuickAddContact(false)
      setFormError(null)
      Promise.all([api.getCategories(), api.getAccounts(), api.getPersons()])
        .then(([cats, accs, pers]) => {
          setCategories(cats || [])
          setAccounts(accs.items || [])
          setPersons(pers || [])

          if (initialData) {
            setFormData({
              type: initialData.type,
              amount: String(initialData.amount),
              my_share_amount: String(initialData.my_share_amount),
              description: initialData.description,
              transaction_at: toLocalDateTimeInput(initialData.transaction_at),
              category_id: String(initialData.category_id),
              bank_account_id: initialData.bank_account_id ? String(initialData.bank_account_id) : '',
              paid_by_person_id: initialData.paid_by_person_id ? String(initialData.paid_by_person_id) : '',
              splits: (initialData.splits || []).map((s) => ({
                person_id: s.person_id,
                share_amount: String(s.share_amount),
              })),
            })
          } else {
            setFormData({
              type: 'EXPENSE',
              amount: '',
              my_share_amount: '',
              description: '',
              transaction_at: toLocalDateTimeInput(),
              category_id: cats[0]?.id ? String(cats[0].id) : '',
              bank_account_id: '',
              paid_by_person_id: '',
              splits: [],
            })
          }
        })
        .catch((err) => console.error(err))
    }
  }, [isOpen, initialData])

  if (!isOpen) return null

  const handleQuickCreateContact = async () => {
    setFormError(null)
    if (!quickContact.name.trim()) {
      setFormError('Please enter a name before saving the new contact.')
      return
    }
    try {
      const created = await api.createPerson({
        name: quickContact.name.trim(),
        phone: quickContact.phone.trim() || null,
        email: quickContact.email.trim() || null,
      })
      await refreshPersons()

      if (quickContact.target === 'PAID_BY') {
        setFormData((prev) => ({
          ...prev,
          paid_by_person_id: String(created.id),
          splits: prev.splits.filter((s) => s.person_id !== created.id),
        }))
      } else {
        setFormData((prev) => ({
          ...prev,
          splits: [...prev.splits, { person_id: created.id, share_amount: '' }],
        }))
      }

      setQuickContact({ name: '', phone: '', email: '', target: 'SPLIT' })
      setShowQuickAddContact(false)
    } catch (err) {
      setFormError(err.message)
    }
  }

  const handleContactsUpdated = async () => {
    const latest = await refreshPersons()
    const validIds = new Set(latest.map((p) => p.person.id))
    setFormData((prev) => ({
      ...prev,
      paid_by_person_id:
        prev.paid_by_person_id && !validIds.has(parseInt(prev.paid_by_person_id))
          ? ''
          : prev.paid_by_person_id,
      splits: prev.splits.filter((s) => validIds.has(parseInt(s.person_id))),
    }))
  }

  const handleAddSplit = () => {
    if (persons.length === 0) {
      setQuickContact((prev) => ({ ...prev, target: 'SPLIT' }))
      setShowQuickAddContact(true)
      return
    }
    const paidById = formData.paid_by_person_id ? parseInt(formData.paid_by_person_id) : null
    const unusedPerson = persons.find(
      (p) =>
        p.person.id !== paidById &&
        !formData.splits.some((s) => parseInt(s.person_id) === p.person.id)
    )
    if (!unusedPerson) {
      alert('All available contacts are already assigned. Add a new contact below!')
      setQuickContact((prev) => ({ ...prev, target: 'SPLIT' }))
      setShowQuickAddContact(true)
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
      updated[index] = {
        ...updated[index],
        [field]: field === 'person_id' ? parseInt(value) : value,
      }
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
    const equalShare = Number((total / count).toFixed(2))
    const myShare = Number((total - equalShare * formData.splits.length).toFixed(2))

    setFormData((prev) => ({
      ...prev,
      my_share_amount: String(myShare),
      splits: prev.splits.map((s) => ({ ...s, share_amount: String(equalShare) })),
    }))
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setFormError(null)

    if (!formData.category_id) {
      setFormError('Category is required.')
      return
    }

    const amount = parseFloat(formData.amount)
    const myShare = parseFloat(formData.my_share_amount)
    if (Number.isNaN(amount) || amount <= 0) {
      setFormError('Total Amount is required and must be greater than 0.')
      return
    }
    if (Number.isNaN(myShare) || myShare < 0) {
      setFormError('My Share is required and cannot be negative.')
      return
    }
    if (myShare > amount + 0.01) {
      setFormError(
        `My Share (${currencySymbol}${myShare.toFixed(2)}) cannot exceed Total Amount (${currencySymbol}${amount.toFixed(2)}).`
      )
      return
    }

    const trimmedDesc = (formData.description || '').trim()
    if (!trimmedDesc) {
      setFormError('Description is required and cannot be blank.')
      return
    }

    if (!formData.transaction_at || Number.isNaN(new Date(formData.transaction_at).getTime())) {
      setFormError('Date & Time is required and must be valid.')
      return
    }

    const paidById = formData.paid_by_person_id ? parseInt(formData.paid_by_person_id) : null
    const bankAccountId = formData.bank_account_id ? parseInt(formData.bank_account_id) : null
    const isBankRequired = formData.type === 'INCOME' || paidById === null

    if (isBankRequired && !bankAccountId) {
      setFormError(
        accounts.length === 0
          ? 'No Bank / Card account exists yet. Please create one in Accounts & Transfers first.'
          : 'Account / Card Profile is required when Paid By is Self or for Income transactions.'
      )
      return
    }

    const parsedSplits =
      formData.type === 'INCOME'
        ? []
        : formData.splits.map((s) => ({
            person_id: parseInt(s.person_id),
            share_amount: parseFloat(s.share_amount),
          }))

    for (let i = 0; i < parsedSplits.length; i += 1) {
      if (!parsedSplits[i].person_id) {
        setFormError(`Please select a contact for split row #${i + 1}.`)
        return
      }
      if (Number.isNaN(parsedSplits[i].share_amount) || parsedSplits[i].share_amount <= 0) {
        setFormError(`Split share amount for row #${i + 1} must be greater than 0.`)
        return
      }
    }

    const splitPersonIds = parsedSplits.map((s) => s.person_id)
    if (new Set(splitPersonIds).size !== splitPersonIds.length) {
      setFormError('The same contact cannot be added twice in Splits. Please combine or remove duplicate rows.')
      return
    }
    if (paidById !== null && splitPersonIds.includes(paidById)) {
      setFormError("The contact selected in 'Paid By' cannot also appear in 'Splits' as owing a share.")
      return
    }

    const splitSum = Number(parsedSplits.reduce((acc, s) => acc + s.share_amount, 0).toFixed(2))
    const combined = Number((myShare + splitSum).toFixed(2))

    if (paidById === null && Math.abs(combined - amount) > 0.01) {
      setFormError(
        `Your Share (${currencySymbol}${myShare.toFixed(2)}) + Split Shares (${currencySymbol}${splitSum.toFixed(2)}) = ${currencySymbol}${combined.toFixed(2)}, which must equal Total Amount (${currencySymbol}${amount.toFixed(2)}). Adjust the shares or click 'Split Equally'.`
      )
      return
    }

    if (paidById !== null && combined > amount + 0.01) {
      setFormError(
        `Your Share (${currencySymbol}${myShare.toFixed(2)}) + Split Shares (${currencySymbol}${splitSum.toFixed(2)}) = ${currencySymbol}${combined.toFixed(2)}, which cannot exceed Total Amount (${currencySymbol}${amount.toFixed(2)}).`
      )
      return
    }

    try {
      const payload = {
        type: formData.type,
        amount,
        my_share_amount: myShare,
        description: trimmedDesc,
        transaction_at: new Date(formData.transaction_at).toISOString(),
        category_id: parseInt(formData.category_id),
        bank_account_id: bankAccountId,
        paid_by_person_id: paidById,
        splits: parsedSplits,
      }

      if (initialData?.id) {
        await api.updateTransaction(initialData.id, payload)
      } else {
        await api.createTransaction(payload)
      }

      onSuccess()
      onClose()
    } catch (err) {
      setFormError(err.message)
    }
  }

  return (
    <>
      <div className="modal-overlay">
        <div className="modal-box" style={{ maxWidth: 620 }}>
          <div className="modal-header">
            <h2 className="modal-title">
              {initialData ? 'Edit Transaction' : 'Record Transaction'}
            </h2>
            <button className="close-btn" onClick={onClose}>
              &times;
            </button>
          </div>

          <form onSubmit={handleSubmit} noValidate>
            {formError && (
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
                {formError}
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.75rem' }}>
              <div>
                <label className="card-title">Type</label>
                <select
                  className="select"
                  value={formData.type}
                  onChange={(e) => {
                    const nextType = e.target.value
                    setFormData((prev) => ({
                      ...prev,
                      type: nextType,
                      splits: nextType === 'INCOME' ? [] : prev.splits,
                      my_share_amount: nextType === 'INCOME' ? prev.amount : prev.my_share_amount,
                    }))
                  }}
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
                <label className="card-title">Total Amount ({currencySymbol})</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="input"
                  required
                  placeholder="0.00"
                  value={formData.amount}
                  onChange={(e) => {
                    const val = e.target.value
                    setFormData((prev) => ({
                      ...prev,
                      amount: val,
                      my_share_amount: prev.splits.length === 0 ? val : prev.my_share_amount,
                    }))
                  }}
                />
              </div>
              <div>
                <label className="card-title">My Share ({currencySymbol})</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  className="input"
                  required
                  placeholder="0.00"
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
                placeholder="e.g. Dinner, Grocery shopping, Fuel"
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
                <label className="card-title">
                  Account / Card Profile{' '}
                  {formData.type === 'INCOME' || !formData.paid_by_person_id ? (
                    <span style={{ color: 'var(--danger)' }}>*</span>
                  ) : (
                    '(Optional)'
                  )}
                </label>
                <select
                  className="select"
                  value={formData.bank_account_id}
                  onChange={(e) => setFormData({ ...formData, bank_account_id: e.target.value })}
                >
                  <option value="">
                    {formData.type === 'INCOME' || !formData.paid_by_person_id
                      ? '-- Select Account / Card --'
                      : 'No account linked (Contact Paid)'}
                  </option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.bank_name} ({currencySymbol}{a.current_balance})
                    </option>
                  ))}
                </select>
                {accounts.length === 0 && (
                  <p style={{ fontSize: '0.75rem', color: 'var(--danger)', marginTop: '0.2rem' }}>
                    Please add an account in the Accounts &amp; Transfers tab first.
                  </p>
                )}
              </div>
            </div>

            <div style={{ marginBottom: '0.75rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.25rem' }}>
                <label className="card-title" style={{ margin: 0 }}>
                  {formData.type === 'INCOME' ? 'Paid By / Received From' : 'Paid By'}
                </label>
                <div style={{ display: 'flex', gap: '0.4rem' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setQuickContact((prev) => ({ ...prev, target: 'PAID_BY' }))
                      setShowQuickAddContact((v) => !v)
                    }}
                  >
                    + New Contact
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setIsContactManagerOpen(true)}
                  >
                    Manage Profiles ({persons.length})
                  </button>
                </div>
              </div>
              <select
                className="select"
                value={formData.paid_by_person_id}
                onChange={(e) => setFormData({ ...formData, paid_by_person_id: e.target.value })}
              >
                <option value="">
                  {formData.type === 'INCOME' ? 'Self / General Income' : 'Self (I paid)'}
                </option>
                {persons.map((p) => (
                  <option key={p.person.id} value={p.person.id}>
                    {p.person.name}
                  </option>
                ))}
              </select>
              {formData.type === 'INCOME' && (
                <p style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                  Select a contact if they sent you this money to settle what they owe you — it will automatically subtract from their owed balance.
                </p>
              )}
            </div>

            {/* Inline Quick Contact Creation */}
            {showQuickAddContact && (
              <div
                style={{
                  background: '#eef2ff',
                  border: '1px solid #c7d2fe',
                  borderRadius: 'var(--radius)',
                  padding: '0.75rem',
                  marginBottom: '0.75rem',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                  <strong style={{ fontSize: '0.85rem', color: 'var(--primary)' }}>
                    Quick Add Contact ({quickContact.target === 'PAID_BY' ? 'Set as Payer' : 'Add to Split'})
                  </strong>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setShowQuickAddContact(false)}
                  >
                    Close
                  </button>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginBottom: '0.5rem' }}>
                  <input
                    type="text"
                    className="input"
                    placeholder="Contact Name *"
                    value={quickContact.name}
                    onChange={(e) => setQuickContact({ ...quickContact, name: e.target.value })}
                  />
                  <input
                    type="text"
                    className="input"
                    placeholder="Phone (optional)"
                    value={quickContact.phone}
                    onChange={(e) => setQuickContact({ ...quickContact, phone: e.target.value })}
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                  <select
                    className="select"
                    style={{ width: 'auto' }}
                    value={quickContact.target}
                    onChange={(e) => setQuickContact({ ...quickContact, target: e.target.value })}
                  >
                    <option value="SPLIT">Add to Split</option>
                    <option value="PAID_BY">Set as Paid By</option>
                  </select>
                  <button type="button" className="btn btn-sm" onClick={handleQuickCreateContact}>
                    Save Contact
                  </button>
                </div>
              </div>
            )}

            {/* Splits Section (EXPENSE only) */}
            {formData.type === 'EXPENSE' && (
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
                      + Add Contact to Split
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
                      min="0.01"
                      required
                      placeholder={`Share (${currencySymbol})`}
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
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '1.25rem' }}>
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn">
                {initialData ? 'Update Transaction' : 'Save Transaction'}
              </button>
            </div>
          </form>
        </div>
      </div>

      <ContactManagerModal
        isOpen={isContactManagerOpen}
        onClose={() => setIsContactManagerOpen(false)}
        onContactsUpdated={handleContactsUpdated}
      />
    </>
  )
}
