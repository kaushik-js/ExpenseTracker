import React, { useState, useEffect } from 'react'
import { api } from '../api/client'
import { useCurrency } from '../context/CurrencyContext'

const EMPTY_BASE_FILTERS = {}

const EMPTY_COL_FILTERS = {
  date_query: '',
  q: '',
  category_id: '',
  paid_by: '',
  bank_select: '',
  type: '',
  min_amount: '',
  max_amount: '',
  min_my_share: '',
  max_my_share: '',
  split_select: '',
}

export default function TransactionTable({
  baseFilters = EMPTY_BASE_FILTERS,
  categories = [],
  accounts = [],
  persons = [],
  onEdit,
  onDeleted,
  onColFiltersChange,
  refreshTrigger = 0,
  pageSize = 25,
}) {
  const { formatAmount } = useCurrency()
  const [transactions, setTransactions] = useState([])
  const [totalCount, setTotalCount] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false)

  const [sortBy, setSortBy] = useState('transaction_at')
  const [sortOrder, setSortOrder] = useState('desc')
  const [colFilters, setColFilters] = useState(EMPTY_COL_FILTERS)
  const [showMobileFilters, setShowMobileFilters] = useState(false)

  const baseFiltersKey = JSON.stringify(baseFilters)

  useEffect(() => {
    setPage(1)
  }, [baseFiltersKey, colFilters, sortBy, sortOrder])

  const loadTransactions = (isCancelled = () => false) => {
    setLoading(true)
    const parsedBase = JSON.parse(baseFiltersKey)
    const params = {
      ...parsedBase,
      sort_by: sortBy,
      sort_order: sortOrder,
      page,
      limit: pageSize,
    }

    if (colFilters.date_query) params.date_query = colFilters.date_query
    if (colFilters.q) params.q = colFilters.q
    if (colFilters.category_id) params.category_id = colFilters.category_id
    if (colFilters.paid_by) params.paid_by = colFilters.paid_by

    if (colFilters.bank_select === 'NONE') {
      params.bank_filter = 'NONE'
      delete params.bank_account_id
    } else if (colFilters.bank_select) {
      params.bank_account_id = colFilters.bank_select
    }

    if (colFilters.type) params.type = colFilters.type
    if (colFilters.min_amount !== '') params.min_amount = colFilters.min_amount
    if (colFilters.max_amount !== '') params.max_amount = colFilters.max_amount
    if (colFilters.min_my_share !== '') params.min_my_share = colFilters.min_my_share
    if (colFilters.max_my_share !== '') params.max_my_share = colFilters.max_my_share

    if (colFilters.split_select === 'YES' || colFilters.split_select === 'NO') {
      params.has_splits = colFilters.split_select
    } else if (colFilters.split_select) {
      params.split_person_id = colFilters.split_select
    }

    api
      .getTransactions(params)
      .then((res) => {
        if (isCancelled()) return
        setTransactions(res.items || [])
        setTotalCount(res.total_count || 0)
        setHasLoadedOnce(true)
      })
      .catch((err) => {
        if (!isCancelled()) alert(err.message)
      })
      .finally(() => {
        if (!isCancelled()) setLoading(false)
      })
  }

  useEffect(() => {
    let cancelled = false
    const timer = setTimeout(() => {
      loadTransactions(() => cancelled)
    }, 150)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [baseFiltersKey, colFilters, sortBy, sortOrder, page, refreshTrigger, pageSize])

  const handleSort = (column) => {
    if (sortBy === column) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortBy(column)
      setSortOrder('asc')
    }
  }

  const renderSortIcon = (column) => {
    if (sortBy !== column) {
      return <span style={{ opacity: 0.35, marginLeft: '0.25rem' }}>⇅</span>
    }
    return (
      <span style={{ color: 'var(--primary)', marginLeft: '0.25rem' }}>
        {sortOrder === 'asc' ? '▲' : '▼'}
      </span>
    )
  }

  const handleColFilterChange = (key, value) => {
    setColFilters((prev) => {
      const next = { ...prev, [key]: value }
      if (onColFiltersChange) onColFiltersChange(next)
      return next
    })
  }

  const clearColFilters = () => {
    setColFilters(EMPTY_COL_FILTERS)
    if (onColFiltersChange) onColFiltersChange(EMPTY_COL_FILTERS)
  }

  const hasActiveColFilters = Object.values(colFilters).some((v) => v !== '')

  const handleDelete = async (id) => {
    if (!confirm('Are you sure you want to delete this transaction? Bank balances will be reversed.')) return
    try {
      await api.deleteTransaction(id)
      loadTransactions()
      if (onDeleted) onDeleted()
    } catch (err) {
      alert(err.message)
    }
  }

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize))

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
        <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
          Showing {transactions.length} of {totalCount} transaction(s)
          {loading && hasLoadedOnce ? ' • Updating...' : ''}
        </span>
        {hasActiveColFilters && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={clearColFilters}
          >
            Clear Column Filters
          </button>
        )}
      </div>

      <div className="desktop-only table-container">
        <table>
          <thead>
            <tr>
              <th style={{ cursor: 'pointer', whiteSpace: 'nowrap' }} onClick={() => handleSort('transaction_at')}>
                Date {renderSortIcon('transaction_at')}
              </th>
              <th style={{ cursor: 'pointer', whiteSpace: 'nowrap' }} onClick={() => handleSort('description')}>
                Description {renderSortIcon('description')}
              </th>
              <th style={{ cursor: 'pointer', whiteSpace: 'nowrap' }} onClick={() => handleSort('category_name')}>
                Category {renderSortIcon('category_name')}
              </th>
              <th style={{ cursor: 'pointer', whiteSpace: 'nowrap' }} onClick={() => handleSort('paid_by_person_name')}>
                Paid By {renderSortIcon('paid_by_person_name')}
              </th>
              <th style={{ cursor: 'pointer', whiteSpace: 'nowrap' }} onClick={() => handleSort('bank_name')}>
                Account {renderSortIcon('bank_name')}
              </th>
              <th style={{ cursor: 'pointer', whiteSpace: 'nowrap' }} onClick={() => handleSort('amount')}>
                Total {renderSortIcon('amount')}
              </th>
              <th style={{ cursor: 'pointer', whiteSpace: 'nowrap' }} onClick={() => handleSort('my_share_amount')}>
                My Share {renderSortIcon('my_share_amount')}
              </th>
              <th style={{ cursor: 'pointer', whiteSpace: 'nowrap' }} onClick={() => handleSort('splits_total')}>
                Splits {renderSortIcon('splits_total')}
              </th>
              <th>Actions</th>
            </tr>

            {/* Column Filters Row */}
            <tr style={{ background: '#f1f5f9' }}>
              <th style={{ padding: '0.4rem' }}>
                <input
                  type="text"
                  className="input"
                  style={{ fontSize: '0.75rem', padding: '0.25rem 0.4rem', minWidth: 95 }}
                  placeholder="YYYY-MM-DD"
                  value={colFilters.date_query}
                  onChange={(e) => handleColFilterChange('date_query', e.target.value)}
                />
              </th>
              <th style={{ padding: '0.4rem' }}>
                <input
                  type="text"
                  className="input"
                  style={{ fontSize: '0.75rem', padding: '0.25rem 0.4rem', minWidth: 110 }}
                  placeholder="Filter desc..."
                  value={colFilters.q}
                  onChange={(e) => handleColFilterChange('q', e.target.value)}
                />
              </th>
              <th style={{ padding: '0.4rem' }}>
                <select
                  className="select"
                  style={{ fontSize: '0.75rem', padding: '0.25rem 0.4rem', minWidth: 100 }}
                  value={colFilters.category_id}
                  onChange={(e) => handleColFilterChange('category_id', e.target.value)}
                >
                  <option value="">All</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </th>
              <th style={{ padding: '0.4rem' }}>
                <select
                  className="select"
                  style={{ fontSize: '0.75rem', padding: '0.25rem 0.4rem', minWidth: 95 }}
                  value={colFilters.paid_by}
                  onChange={(e) => handleColFilterChange('paid_by', e.target.value)}
                >
                  <option value="">All</option>
                  <option value="SELF">Self</option>
                  <option value="OTHERS">Others</option>
                  {persons.map((p) => (
                    <option key={p.person.id} value={String(p.person.id)}>
                      {p.person.name}
                    </option>
                  ))}
                </select>
              </th>
              <th style={{ padding: '0.4rem' }}>
                <select
                  className="select"
                  style={{ fontSize: '0.75rem', padding: '0.25rem 0.4rem', minWidth: 95 }}
                  value={colFilters.bank_select}
                  onChange={(e) => handleColFilterChange('bank_select', e.target.value)}
                >
                  <option value="">All</option>
                  <option value="NONE">Unlinked</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={String(a.id)}>
                      {a.bank_name}
                    </option>
                  ))}
                </select>
              </th>
              <th style={{ padding: '0.4rem' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: 85 }}>
                  <select
                    className="select"
                    style={{ fontSize: '0.7rem', padding: '0.15rem 0.3rem' }}
                    value={colFilters.type}
                    onChange={(e) => handleColFilterChange('type', e.target.value)}
                  >
                    <option value="">All Types</option>
                    <option value="EXPENSE">Expense</option>
                    <option value="INCOME">Income</option>
                  </select>
                  <div style={{ display: 'flex', gap: '0.2rem' }}>
                    <input
                      type="number"
                      className="input"
                      style={{ fontSize: '0.7rem', padding: '0.15rem 0.25rem', width: 55 }}
                      placeholder="Min"
                      value={colFilters.min_amount}
                      onChange={(e) => handleColFilterChange('min_amount', e.target.value)}
                    />
                    <input
                      type="number"
                      className="input"
                      style={{ fontSize: '0.7rem', padding: '0.15rem 0.25rem', width: 55 }}
                      placeholder="Max"
                      value={colFilters.max_amount}
                      onChange={(e) => handleColFilterChange('max_amount', e.target.value)}
                    />
                  </div>
                </div>
              </th>
              <th style={{ padding: '0.4rem' }}>
                <div style={{ display: 'flex', gap: '0.2rem', minWidth: 85 }}>
                  <input
                    type="number"
                    className="input"
                    style={{ fontSize: '0.7rem', padding: '0.2rem 0.25rem', width: 55 }}
                    placeholder="Min"
                    value={colFilters.min_my_share}
                    onChange={(e) => handleColFilterChange('min_my_share', e.target.value)}
                  />
                  <input
                    type="number"
                    className="input"
                    style={{ fontSize: '0.7rem', padding: '0.2rem 0.25rem', width: 55 }}
                    placeholder="Max"
                    value={colFilters.max_my_share}
                    onChange={(e) => handleColFilterChange('max_my_share', e.target.value)}
                  />
                </div>
              </th>
              <th style={{ padding: '0.4rem' }}>
                <select
                  className="select"
                  style={{ fontSize: '0.75rem', padding: '0.25rem 0.4rem', minWidth: 95 }}
                  value={colFilters.split_select}
                  onChange={(e) => handleColFilterChange('split_select', e.target.value)}
                >
                  <option value="">All</option>
                  <option value="YES">Has Splits</option>
                  <option value="NO">No Splits</option>
                  {persons.map((p) => (
                    <option key={p.person.id} value={String(p.person.id)}>
                      With {p.person.name}
                    </option>
                  ))}
                </select>
              </th>
              <th style={{ padding: '0.4rem' }} />
            </tr>
          </thead>

          <tbody>
            {loading && !hasLoadedOnce ? (
              <tr>
                <td colSpan="9" style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                  Loading transactions...
                </td>
              </tr>
            ) : transactions.length === 0 ? (
              <tr>
                <td colSpan="9" style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                  No matching transactions found.
                </td>
              </tr>
            ) : (
              transactions.map((tx) => (
                <tr key={tx.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{tx.transaction_at.substring(0, 10)}</td>
                  <td style={{ fontWeight: 500 }}>{tx.description}</td>
                  <td>
                    <span className="badge badge-neutral">{tx.category_name}</span>
                  </td>
                  <td>{tx.paid_by_person_name || 'Self'}</td>
                  <td>{tx.bank_name || '—'}</td>
                  <td
                    style={{
                      fontWeight: 600,
                      whiteSpace: 'nowrap',
                      color: tx.type === 'INCOME' ? 'var(--success)' : 'inherit',
                    }}
                  >
                    {tx.type === 'INCOME' ? '+' : '-'}
                    {formatAmount(tx.amount)}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>{formatAmount(tx.my_share_amount)}</td>
                  <td>
                    {tx.splits.length > 0
                      ? tx.splits.map((s) => `${s.person_name}: ${formatAmount(s.share_amount)}`).join(', ')
                      : 'None'}
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: '0.35rem' }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => onEdit && onEdit(tx)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => handleDelete(tx.id)}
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

      {/* Mobile Card View & Collapsible Filter/Sort Panel */}
      <div className="mobile-only">
        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.75rem' }}>
          <input
            type="text"
            className="input"
            placeholder="Search description..."
            value={colFilters.q}
            onChange={(e) => handleColFilterChange('q', e.target.value)}
          />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ whiteSpace: 'nowrap' }}
            onClick={() => setShowMobileFilters((v) => !v)}
          >
            {showMobileFilters ? 'Hide Filters' : 'Filters & Sort'}
          </button>
        </div>

        {showMobileFilters && (
          <div
            style={{
              background: '#f8fafc',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius)',
              padding: '0.75rem',
              marginBottom: '0.85rem',
            }}
          >
            <div className="form-grid-2">
              <div>
                <label className="card-title">Sort By</label>
                <select className="select" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
                  <option value="transaction_at">Date</option>
                  <option value="amount">Total Amount</option>
                  <option value="my_share_amount">My Share</option>
                  <option value="description">Description</option>
                  <option value="category_name">Category</option>
                  <option value="paid_by_person_name">Paid By</option>
                  <option value="bank_name">Account</option>
                  <option value="splits_total">Splits</option>
                </select>
              </div>
              <div>
                <label className="card-title">Order</label>
                <select className="select" value={sortOrder} onChange={(e) => setSortOrder(e.target.value)}>
                  <option value="desc">Descending (Newest / High)</option>
                  <option value="asc">Ascending (Oldest / Low)</option>
                </select>
              </div>
              <div>
                <label className="card-title">Flow Type</label>
                <select
                  className="select"
                  value={colFilters.type}
                  onChange={(e) => handleColFilterChange('type', e.target.value)}
                >
                  <option value="">All Types</option>
                  <option value="EXPENSE">Expense</option>
                  <option value="INCOME">Income</option>
                </select>
              </div>
              <div>
                <label className="card-title">Category</label>
                <select
                  className="select"
                  value={colFilters.category_id}
                  onChange={(e) => handleColFilterChange('category_id', e.target.value)}
                >
                  <option value="">All Categories</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="card-title">Paid By</label>
                <select
                  className="select"
                  value={colFilters.paid_by}
                  onChange={(e) => handleColFilterChange('paid_by', e.target.value)}
                >
                  <option value="">All</option>
                  <option value="SELF">Self</option>
                  <option value="OTHERS">Others</option>
                  {persons.map((p) => (
                    <option key={p.person.id} value={String(p.person.id)}>
                      {p.person.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="card-title">Account</label>
                <select
                  className="select"
                  value={colFilters.bank_select}
                  onChange={(e) => handleColFilterChange('bank_select', e.target.value)}
                >
                  <option value="">All</option>
                  <option value="NONE">Unlinked</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={String(a.id)}>
                      {a.bank_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="card-title">Date Prefix</label>
                <input
                  type="text"
                  className="input"
                  placeholder="YYYY-MM-DD"
                  value={colFilters.date_query}
                  onChange={(e) => handleColFilterChange('date_query', e.target.value)}
                />
              </div>
              <div>
                <label className="card-title">Splits</label>
                <select
                  className="select"
                  value={colFilters.split_select}
                  onChange={(e) => handleColFilterChange('split_select', e.target.value)}
                >
                  <option value="">All</option>
                  <option value="YES">Has Splits</option>
                  <option value="NO">No Splits</option>
                  {persons.map((p) => (
                    <option key={p.person.id} value={String(p.person.id)}>
                      With {p.person.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          {loading && !hasLoadedOnce ? (
            <p style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '1rem' }}>
              Loading transactions...
            </p>
          ) : transactions.length === 0 ? (
            <p style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '1rem' }}>
              No matching transactions found.
            </p>
          ) : (
            transactions.map((tx) => (
              <div key={tx.id} className="mobile-tx-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '0.98rem' }}>{tx.description}</div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                      {tx.transaction_at.substring(0, 10)} &bull; {tx.paid_by_person_name || 'Self'} &bull;{' '}
                      {tx.bank_name || '—'}
                    </div>
                  </div>
                  <div
                    style={{
                      fontWeight: 700,
                      fontSize: '1rem',
                      whiteSpace: 'nowrap',
                      color: tx.type === 'INCOME' ? 'var(--success)' : 'var(--danger)',
                    }}
                  >
                    {tx.type === 'INCOME' ? '+' : '-'}
                    {formatAmount(tx.amount)}
                  </div>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', alignItems: 'center', fontSize: '0.8rem' }}>
                  <span className="badge badge-neutral">{tx.category_name}</span>
                  <span className="badge badge-neutral">My Share: {formatAmount(tx.my_share_amount)}</span>
                  {tx.splits.length > 0 && (
                    <span className="badge badge-warning">
                      Splits: {tx.splits.map((s) => `${s.person_name} ${formatAmount(s.share_amount)}`).join(', ')}
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', marginTop: '0.2rem' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ flex: 1 }}
                    onClick={() => onEdit && onEdit(tx)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    style={{ flex: 1 }}
                    onClick={() => handleDelete(tx.id)}
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '0.5rem', marginTop: '0.75rem' }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            Prev
          </button>
          <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </button>
        </div>
      )}
    </div>
  )
}
