import { LocalAppError, round2 } from '../sqliteAdapter.js'
import { adjustAccountBalance, getAccountById } from './accountTransferService.js'
import { getCategoryById } from './categoryService.js'
import { getAllPeopleDebtAggregates, getPersonBalanceBreakdown, getPersonById } from './personSettlementService.js'

const SORT_COLUMN_MAP = {
  transaction_at: 't.transaction_at',
  description: 'LOWER(t.description)',
  category_name: 'LOWER(c.name)',
  paid_by_person_name: "LOWER(COALESCE(p.name, 'Self'))",
  bank_name: "LOWER(COALESCE(b.bank_name, ''))",
  amount: 't.amount',
  my_share_amount: 't.my_share_amount',
  splits_total: '(t.amount - t.my_share_amount)',
  type: 't.type',
}

function validateNonEmptyDescription(value) {
  const cleaned = String(value ?? '').trim()
  if (!cleaned || cleaned.length > 255) {
    throw new LocalAppError('INVALID_DESCRIPTION', 'Description is required and cannot be blank.', 422)
  }
  return cleaned
}

function validateIsoDatetime(value) {
  const cleaned = String(value ?? '').trim()
  if (!cleaned) {
    throw new LocalAppError('INVALID_DATE', 'Date & Time is required.', 422)
  }
  const isoPattern = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/
  const parsed = Date.parse(cleaned)
  if (!isoPattern.test(cleaned) || Number.isNaN(parsed)) {
    throw new LocalAppError(
      'INVALID_DATE',
      'Date & Time must be a valid ISO-8601 date or datetime (e.g., 2026-12-02T14:30:00Z).',
      422
    )
  }
  return cleaned
}

export function applyBankBalanceDelta(conn, { bankAccountId, txType, amount, paidByPersonId, isReversal = false }) {
  if (!bankAccountId) return
  if (txType === 'EXPENSE' && paidByPersonId !== null && paidByPersonId !== undefined) {
    return
  }
  const multiplier = isReversal ? -1.0 : 1.0
  const delta = txType === 'EXPENSE' ? -Number(amount) : Number(amount)
  adjustAccountBalance(conn, bankAccountId, round2(delta * multiplier))
}

function validateForeignKeys(conn, categoryId, bankAccountId, paidByPersonId, splitPersonIds) {
  if (categoryId !== null && categoryId !== undefined) {
    if (!getCategoryById(conn, categoryId)) {
      throw new LocalAppError('CATEGORY_NOT_FOUND', `Category with ID ${categoryId} does not exist.`, 404)
    }
  }
  if (bankAccountId !== null && bankAccountId !== undefined) {
    if (!getAccountById(conn, bankAccountId)) {
      throw new LocalAppError('ACCOUNT_NOT_FOUND', `Bank account with ID ${bankAccountId} does not exist.`, 404)
    }
  }
  if (paidByPersonId !== null && paidByPersonId !== undefined) {
    if (!getPersonById(conn, paidByPersonId)) {
      throw new LocalAppError('PERSON_NOT_FOUND', `Payer person with ID ${paidByPersonId} does not exist.`, 404)
    }
  }
  for (const pid of splitPersonIds) {
    if (!getPersonById(conn, pid)) {
      throw new LocalAppError('PERSON_NOT_FOUND', `Split person with ID ${pid} does not exist.`, 404)
    }
  }
}

function getSplitsForTransaction(conn, transactionId) {
  return conn
    .all(
      `SELECT s.id, s.person_id, p.name AS person_name, s.share_amount
       FROM transaction_splits s
       JOIN persons p ON s.person_id = p.id
       WHERE s.transaction_id = ?
       ORDER BY s.id ASC`,
      [transactionId]
    )
    .map((r) => ({
      id: r.id,
      person_id: r.person_id,
      person_name: r.person_name,
      share_amount: Number(r.share_amount),
    }))
}

export function getTransactionByIdRow(conn, transactionId) {
  return conn.get(
    `SELECT t.id, t.type, t.amount, t.my_share_amount, t.description,
            t.transaction_at, t.category_id, c.name AS category_name,
            CASE WHEN b.deleted_at IS NULL THEN t.bank_account_id ELSE NULL END AS bank_account_id,
            CASE WHEN b.deleted_at IS NULL THEN b.bank_name ELSE NULL END AS bank_name,
            t.paid_by_person_id, p.name AS paid_by_person_name,
            t.created_at, t.updated_at
     FROM transactions t
     JOIN categories c ON t.category_id = c.id
     LEFT JOIN bank_accounts b ON t.bank_account_id = b.id
     LEFT JOIN persons p ON t.paid_by_person_id = p.id
     WHERE t.id = ? AND t.deleted_at IS NULL`,
    [transactionId]
  )
}

function normalizeTransactionParams(raw = {}) {
  const parseOptInt = (v) => (v !== undefined && v !== null && v !== '' ? Number(v) : null)
  const parseOptFloat = (v) => (v !== undefined && v !== null && v !== '' ? Number(v) : null)
  const parseOptStr = (v) => (v !== undefined && v !== null && String(v).trim() !== '' ? String(v) : null)

  return {
    txType: raw.type || raw.tx_type || 'ALL',
    categoryId: parseOptInt(raw.category_id),
    bankAccountId: parseOptInt(raw.bank_account_id),
    bankFilter: parseOptStr(raw.bank_filter),
    personId: parseOptInt(raw.person_id),
    paidBy: parseOptStr(raw.paid_by),
    splitPersonId: parseOptInt(raw.split_person_id),
    hasSplits: parseOptStr(raw.has_splits),
    debtFilter: parseOptStr(raw.debt_filter),
    startDate: parseOptStr(raw.start_date),
    endDate: parseOptStr(raw.end_date),
    dateQuery: parseOptStr(raw.date_query),
    searchQuery: parseOptStr(raw.q ?? raw.search_query),
    minAmount: parseOptFloat(raw.min_amount),
    maxAmount: parseOptFloat(raw.max_amount),
    minMyShare: parseOptFloat(raw.min_my_share),
    maxMyShare: parseOptFloat(raw.max_my_share),
    sortBy: raw.sort_by || 'transaction_at',
    sortOrder: raw.sort_order || 'desc',
    granularity: raw.granularity || 'monthly',
    page: Math.max(1, Number(raw.page || 1)),
    limit: Math.min(100, Math.max(1, Number(raw.limit || 50))),
  }
}

function buildTransactionWhereClause(filters, includeTypeFilter = true) {
  const conditions = ['t.deleted_at IS NULL']
  const params = []

  if (includeTypeFilter && filters.txType && filters.txType !== 'ALL') {
    conditions.push('t.type = ?')
    params.push(filters.txType)
  }

  if (filters.categoryId !== null) {
    conditions.push('t.category_id = ?')
    params.push(filters.categoryId)
  }

  if (filters.bankAccountId !== null) {
    conditions.push('t.bank_account_id = ? AND b.deleted_at IS NULL')
    params.push(filters.bankAccountId)
  } else if (filters.bankFilter === 'NONE') {
    conditions.push('(t.bank_account_id IS NULL OR b.deleted_at IS NOT NULL)')
  }

  if (filters.personId !== null) {
    conditions.push(
      `(t.paid_by_person_id = ? OR EXISTS (SELECT 1 FROM transaction_splits s WHERE s.transaction_id = t.id AND s.person_id = ?))`
    )
    params.push(filters.personId, filters.personId)
  }

  if (filters.paidBy && filters.paidBy !== 'ALL') {
    if (filters.paidBy === 'SELF') {
      conditions.push('t.paid_by_person_id IS NULL')
    } else if (filters.paidBy === 'OTHERS') {
      conditions.push('t.paid_by_person_id IS NOT NULL')
    } else if (/^\d+$/.test(filters.paidBy)) {
      conditions.push('t.paid_by_person_id = ?')
      params.push(Number(filters.paidBy))
    } else {
      conditions.push("COALESCE(p.name, 'Self') LIKE ?")
      params.push(`%${filters.paidBy.trim()}%`)
    }
  }

  if (filters.splitPersonId !== null) {
    conditions.push(
      `EXISTS (SELECT 1 FROM transaction_splits s WHERE s.transaction_id = t.id AND s.person_id = ?)`
    )
    params.push(filters.splitPersonId)
  }

  if (filters.hasSplits === 'YES') {
    conditions.push('EXISTS (SELECT 1 FROM transaction_splits s WHERE s.transaction_id = t.id)')
  } else if (filters.hasSplits === 'NO') {
    conditions.push('NOT EXISTS (SELECT 1 FROM transaction_splits s WHERE s.transaction_id = t.id)')
  }

  if (filters.debtFilter === 'OWES_BY') {
    conditions.push(
      `(t.paid_by_person_id IS NULL AND EXISTS (SELECT 1 FROM transaction_splits s WHERE s.transaction_id = t.id))`
    )
  } else if (filters.debtFilter === 'I_OWES') {
    conditions.push("(t.type = 'EXPENSE' AND t.paid_by_person_id IS NOT NULL AND t.my_share_amount > 0)")
  }

  if (filters.startDate) {
    conditions.push('t.transaction_at >= ?')
    params.push(filters.startDate)
  }

  if (filters.endDate) {
    const endVal = filters.endDate.length === 10 ? `${filters.endDate}T23:59:59Z` : filters.endDate
    conditions.push('t.transaction_at <= ?')
    params.push(endVal)
  }

  if (filters.dateQuery) {
    conditions.push('t.transaction_at LIKE ?')
    params.push(`${filters.dateQuery.trim()}%`)
  }

  if (filters.searchQuery) {
    const term = `%${filters.searchQuery.trim()}%`
    conditions.push('(t.description LIKE ? OR c.name LIKE ?)')
    params.push(term, term)
  }

  if (filters.minAmount !== null && !Number.isNaN(filters.minAmount)) {
    conditions.push('t.amount >= ?')
    params.push(filters.minAmount)
  }
  if (filters.maxAmount !== null && !Number.isNaN(filters.maxAmount)) {
    conditions.push('t.amount <= ?')
    params.push(filters.maxAmount)
  }
  if (filters.minMyShare !== null && !Number.isNaN(filters.minMyShare)) {
    conditions.push('t.my_share_amount >= ?')
    params.push(filters.minMyShare)
  }
  if (filters.maxMyShare !== null && !Number.isNaN(filters.maxMyShare)) {
    conditions.push('t.my_share_amount <= ?')
    params.push(filters.maxMyShare)
  }

  return [conditions.join(' AND '), params]
}

function queryTransactions(conn, filters, limit, offset) {
  const [whereClause, params] = buildTransactionWhereClause(filters, true)
  const sortExpr = SORT_COLUMN_MAP[filters.sortBy] || 't.transaction_at'
  const orderDir = String(filters.sortOrder).toLowerCase() === 'asc' ? 'ASC' : 'DESC'

  const countRow = conn.get(
    `SELECT COUNT(*) AS total
     FROM transactions t
     JOIN categories c ON t.category_id = c.id
     LEFT JOIN bank_accounts b ON t.bank_account_id = b.id
     LEFT JOIN persons p ON t.paid_by_person_id = p.id
     WHERE ${whereClause}`,
    params
  )
  const totalCount = Number(countRow?.total ?? 0)

  const rows = conn.all(
    `SELECT t.id, t.type, t.amount, t.my_share_amount, t.description,
            t.transaction_at, t.category_id, c.name AS category_name,
            CASE WHEN b.deleted_at IS NULL THEN t.bank_account_id ELSE NULL END AS bank_account_id,
            CASE WHEN b.deleted_at IS NULL THEN b.bank_name ELSE NULL END AS bank_name,
            t.paid_by_person_id, p.name AS paid_by_person_name,
            t.created_at, t.updated_at
     FROM transactions t
     JOIN categories c ON t.category_id = c.id
     LEFT JOIN bank_accounts b ON t.bank_account_id = b.id
     LEFT JOIN persons p ON t.paid_by_person_id = p.id
     WHERE ${whereClause}
     ORDER BY ${sortExpr} ${orderDir}, t.id DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  )

  const items = rows.map((r) => ({
    ...r,
    amount: Number(r.amount),
    my_share_amount: Number(r.my_share_amount),
    splits: getSplitsForTransaction(conn, r.id),
  }))

  return [items, totalCount]
}

function validateSplitsPayload(splits) {
  if (!Array.isArray(splits)) return []
  return splits.map((s) => {
    const shareAmount = Number(s?.share_amount)
    const personId = Number(s?.person_id)
    if (!personId || !Number.isInteger(personId)) {
      throw new LocalAppError('INVALID_SPLITS', 'Split Share Contact is required.', 422)
    }
    if (!Number.isFinite(shareAmount) || shareAmount <= 0) {
      throw new LocalAppError('INVALID_SPLITS', 'Split Share Amount must be greater than 0.', 422)
    }
    return { person_id: personId, share_amount: round2(shareAmount) }
  })
}

export function createTransaction(conn, data) {
  const txType = data?.type
  if (!['EXPENSE', 'INCOME'].includes(txType)) {
    throw new LocalAppError('INVALID_TYPE', "Type must be 'EXPENSE' or 'INCOME'.", 422)
  }

  const rawAmount = Number(data?.amount)
  const rawMyShare = Number(data?.my_share_amount)
  if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
    throw new LocalAppError('INVALID_AMOUNT', 'Total Amount must be greater than 0.', 422)
  }
  if (!Number.isFinite(rawMyShare) || rawMyShare < 0) {
    throw new LocalAppError('INVALID_AMOUNT', 'My Share must be 0 or greater.', 422)
  }

  const amount = round2(rawAmount)
  const myShareAmount = round2(rawMyShare)
  const description = validateNonEmptyDescription(data?.description)
  const transactionAt = validateIsoDatetime(data?.transaction_at)
  const categoryId = Number(data?.category_id)
  if (!categoryId || !Number.isInteger(categoryId) || categoryId <= 0) {
    throw new LocalAppError('INVALID_CATEGORY', 'Category is required.', 422)
  }

  const bankAccountId =
    data?.bank_account_id !== undefined && data?.bank_account_id !== null ? Number(data.bank_account_id) : null
  const paidByPersonId =
    data?.paid_by_person_id !== undefined && data?.paid_by_person_id !== null ? Number(data.paid_by_person_id) : null
  const splits = validateSplitsPayload(data?.splits || [])

  if (myShareAmount > amount + 0.01) {
    throw new LocalAppError(
      'INVALID_AMOUNT',
      `My Share (${myShareAmount.toFixed(2)}) cannot exceed Total Amount (${amount.toFixed(2)}).`,
      422
    )
  }

  if ((txType === 'INCOME' || paidByPersonId === null) && bankAccountId === null) {
    throw new LocalAppError(
      'ACCOUNT_REQUIRED',
      'Account / Card is required when Paid By is Self or for Income transactions.',
      422
    )
  }

  const splitTotal = round2(splits.reduce((sum, s) => sum + s.share_amount, 0))
  const expectedTotal = round2(myShareAmount + splitTotal)

  if (paidByPersonId === null) {
    if (Math.abs(expectedTotal - amount) > 0.01) {
      throw new LocalAppError(
        'INVALID_SPLITS',
        `Your Share (${myShareAmount.toFixed(2)}) + Split Shares (${splitTotal.toFixed(2)}) = ${expectedTotal.toFixed(2)}, which must equal Total Amount (${amount.toFixed(2)}) when Paid By is Self.`,
        422
      )
    }
  } else if (expectedTotal > amount + 0.01) {
    throw new LocalAppError(
      'INVALID_SPLITS',
      `Your Share (${myShareAmount.toFixed(2)}) + Split Shares (${splitTotal.toFixed(2)}) = ${expectedTotal.toFixed(2)}, which cannot exceed Total Amount (${amount.toFixed(2)}).`,
      422
    )
  }

  const splitPersonIds = splits.map((s) => s.person_id)
  if (splitPersonIds.length !== new Set(splitPersonIds).size) {
    throw new LocalAppError(
      'INVALID_SPLITS',
      'The same contact cannot be added multiple times in Splits. Please combine or remove duplicate rows.',
      422
    )
  }
  if (paidByPersonId !== null && splitPersonIds.includes(paidByPersonId)) {
    throw new LocalAppError(
      'INVALID_SPLITS',
      "The contact selected in 'Paid By' cannot also appear in 'Splits' as owing a share.",
      422
    )
  }
  if (txType === 'INCOME' && splits.length > 0) {
    throw new LocalAppError(
      'INVALID_SPLITS',
      'Splits are only supported for EXPENSE transactions. Leave Splits empty for INCOME.',
      422
    )
  }

  return conn.transaction(() => {
    validateForeignKeys(conn, categoryId, bankAccountId, paidByPersonId, splitPersonIds)

    const inserted = conn.run(
      `INSERT INTO transactions (
         type, amount, my_share_amount, description,
         transaction_at, category_id, bank_account_id, paid_by_person_id
       )
       VALUES (?, ROUND(?, 2), ROUND(?, 2), ?, ?, ?, ?, ?)
       RETURNING id`,
      [txType, amount, myShareAmount, description, transactionAt, categoryId, bankAccountId, paidByPersonId]
    )
    const txId = inserted.row.id

    for (const s of splits) {
      conn.run(
        `INSERT INTO transaction_splits (transaction_id, person_id, share_amount)
         VALUES (?, ?, ROUND(?, 2))`,
        [txId, s.person_id, s.share_amount]
      )
    }

    applyBankBalanceDelta(conn, {
      bankAccountId,
      txType,
      amount,
      paidByPersonId,
      isReversal: false,
    })

    const txRow = getTransactionByIdRow(conn, txId)
    return {
      ...txRow,
      amount: Number(txRow.amount),
      my_share_amount: Number(txRow.my_share_amount),
      splits: getSplitsForTransaction(conn, txId),
    }
  })
}

export function listTransactions(conn, queryParams = {}) {
  const filters = normalizeTransactionParams(queryParams)
  const offset = (filters.page - 1) * filters.limit
  const [items, totalCount] = queryTransactions(conn, filters, filters.limit, offset)
  return {
    items,
    total_count: totalCount,
    page: filters.page,
    limit: filters.limit,
  }
}

export function updateTransaction(conn, txId, data) {
  return conn.transaction(() => {
    const existing = getTransactionByIdRow(conn, txId)
    if (!existing) {
      throw new LocalAppError('TRANSACTION_NOT_FOUND', `Transaction with ID ${txId} not found.`, 404)
    }

    const hasKey = (k) => Object.prototype.hasOwnProperty.call(data, k)

    const newType = data.type !== undefined && data.type !== null ? data.type : existing.type
    if (!['EXPENSE', 'INCOME'].includes(newType)) {
      throw new LocalAppError('INVALID_TYPE', "Type must be 'EXPENSE' or 'INCOME'.", 422)
    }

    const newAmount =
      data.amount !== undefined && data.amount !== null ? round2(data.amount) : Number(existing.amount)
    if (!Number.isFinite(newAmount) || newAmount <= 0) {
      throw new LocalAppError('INVALID_AMOUNT', 'Total Amount must be greater than 0.', 422)
    }

    const newMyShare =
      data.my_share_amount !== undefined && data.my_share_amount !== null
        ? round2(data.my_share_amount)
        : Number(existing.my_share_amount)
    if (!Number.isFinite(newMyShare) || newMyShare < 0) {
      throw new LocalAppError('INVALID_AMOUNT', 'My Share must be 0 or greater.', 422)
    }

    const newDesc = validateNonEmptyDescription(
      data.description !== undefined && data.description !== null ? data.description : existing.description
    )
    const newTxAt = validateIsoDatetime(
      data.transaction_at !== undefined && data.transaction_at !== null
        ? data.transaction_at
        : existing.transaction_at
    )
    const newCatId =
      data.category_id !== undefined && data.category_id !== null ? Number(data.category_id) : existing.category_id
    const newBankId = hasKey('bank_account_id') ? data.bank_account_id : existing.bank_account_id
    const newPaidBy = hasKey('paid_by_person_id') ? data.paid_by_person_id : existing.paid_by_person_id

    if (newMyShare > newAmount + 0.01) {
      throw new LocalAppError(
        'INVALID_AMOUNT',
        `My Share (${newMyShare.toFixed(2)}) cannot exceed Total Amount (${newAmount.toFixed(2)}).`,
        400
      )
    }

    if ((newType === 'INCOME' || newPaidBy === null || newPaidBy === undefined) && (newBankId === null || newBankId === undefined)) {
      throw new LocalAppError(
        'ACCOUNT_REQUIRED',
        'Account / Card is required when Paid By is Self or for Income transactions.',
        400
      )
    }

    const existingSplits = getSplitsForTransaction(conn, txId)
    const effectiveSplits =
      data.splits !== undefined && data.splits !== null
        ? validateSplitsPayload(data.splits)
        : existingSplits.map((s) => ({ person_id: s.person_id, share_amount: Number(s.share_amount) }))

    const splitPersonIds = effectiveSplits.map((s) => s.person_id)
    if (splitPersonIds.length !== new Set(splitPersonIds).size) {
      throw new LocalAppError(
        'INVALID_SPLITS',
        'The same contact cannot be added multiple times in Splits. Please combine or remove duplicate rows.',
        400
      )
    }
    if (newType === 'INCOME' && effectiveSplits.length > 0) {
      throw new LocalAppError(
        'INVALID_SPLITS',
        'Splits are only supported for EXPENSE transactions. Remove Splits before switching Type to INCOME.',
        400
      )
    }
    if (newPaidBy !== null && newPaidBy !== undefined && splitPersonIds.includes(newPaidBy)) {
      throw new LocalAppError(
        'INVALID_SPLITS',
        "The contact selected in 'Paid By' cannot also appear in 'Splits' as owing a share.",
        400
      )
    }

    const splitTotal = round2(effectiveSplits.reduce((sum, s) => sum + Number(s.share_amount), 0))
    const combined = round2(newMyShare + splitTotal)

    if (newPaidBy === null || newPaidBy === undefined) {
      if (Math.abs(combined - newAmount) > 0.01) {
        throw new LocalAppError(
          'INVALID_SPLITS',
          `Your Share (${newMyShare.toFixed(2)}) + Split Shares (${splitTotal.toFixed(2)}) = ${combined.toFixed(2)}, which must equal Total Amount (${newAmount.toFixed(2)}) when Paid By is Self.`,
          400
        )
      }
    } else if (combined > newAmount + 0.01) {
      throw new LocalAppError(
        'INVALID_SPLITS',
        `Your Share (${newMyShare.toFixed(2)}) + Split Shares (${splitTotal.toFixed(2)}) = ${combined.toFixed(2)}, which cannot exceed Total Amount (${newAmount.toFixed(2)}).`,
        400
      )
    }

    validateForeignKeys(conn, newCatId, newBankId, newPaidBy, splitPersonIds)

    applyBankBalanceDelta(conn, {
      bankAccountId: existing.bank_account_id,
      txType: existing.type,
      amount: Number(existing.amount),
      paidByPersonId: existing.paid_by_person_id,
      isReversal: true,
    })

    conn.run(
      `UPDATE transactions
       SET type = ?,
           amount = ROUND(?, 2),
           my_share_amount = ROUND(?, 2),
           description = ?,
           transaction_at = ?,
           category_id = ?,
           bank_account_id = ?,
           paid_by_person_id = ?,
           updated_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
       WHERE id = ?`,
      [newType, newAmount, newMyShare, newDesc, newTxAt, newCatId, newBankId, newPaidBy, txId]
    )

    if (data.splits !== undefined && data.splits !== null) {
      conn.run('DELETE FROM transaction_splits WHERE transaction_id = ?', [txId])
      for (const s of effectiveSplits) {
        conn.run(
          `INSERT INTO transaction_splits (transaction_id, person_id, share_amount)
           VALUES (?, ?, ROUND(?, 2))`,
          [txId, s.person_id, s.share_amount]
        )
      }
    }

    applyBankBalanceDelta(conn, {
      bankAccountId: newBankId,
      txType: newType,
      amount: newAmount,
      paidByPersonId: newPaidBy,
      isReversal: false,
    })

    const updated = getTransactionByIdRow(conn, txId)
    return {
      ...updated,
      amount: Number(updated.amount),
      my_share_amount: Number(updated.my_share_amount),
      splits: getSplitsForTransaction(conn, txId),
    }
  })
}

export function deleteTransaction(conn, txId) {
  conn.transaction(() => {
    const existing = getTransactionByIdRow(conn, txId)
    if (!existing) {
      throw new LocalAppError('TRANSACTION_NOT_FOUND', `Transaction with ID ${txId} not found.`, 404)
    }

    applyBankBalanceDelta(conn, {
      bankAccountId: existing.bank_account_id,
      txType: existing.type,
      amount: Number(existing.amount),
      paidByPersonId: existing.paid_by_person_id,
      isReversal: true,
    })

    conn.run(
      `UPDATE transactions
       SET deleted_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
           updated_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
       WHERE id = ? AND deleted_at IS NULL`,
      [txId]
    )
  })
}

export function getMainDashboard(conn, queryParams = {}) {
  const filters = normalizeTransactionParams(queryParams)
  const [whereClause, params] = buildTransactionWhereClause(filters, true)

  const totRow = conn.get(
    `SELECT
        ROUND(COALESCE(SUM(CASE WHEN t.type = 'INCOME'  THEN t.amount ELSE 0.0 END), 0.0), 2) AS total_income,
        ROUND(COALESCE(SUM(CASE WHEN t.type = 'EXPENSE' THEN t.amount ELSE 0.0 END), 0.0), 2) AS total_expense,
        ROUND(COALESCE(SUM(t.my_share_amount), 0.0), 2) AS total_my_share,
        ROUND(COALESCE(SUM(t.amount - t.my_share_amount), 0.0), 2) AS total_split_share
     FROM transactions t
     JOIN categories c ON t.category_id = c.id
     LEFT JOIN bank_accounts b ON t.bank_account_id = b.id
     LEFT JOIN persons p ON t.paid_by_person_id = p.id
     WHERE ${whereClause}`,
    params
  )

  const inc = Number(totRow?.total_income ?? 0)
  const exp = Number(totRow?.total_expense ?? 0)
  const netCashflow = round2(inc - exp)

  let totalOwesByOthers = 0
  let totalIOweOthers = 0
  if (filters.personId !== null) {
    const b = getPersonBalanceBreakdown(conn, filters.personId)
    totalOwesByOthers = b.net_balance > 0 ? round2(b.net_balance) : 0.0
    totalIOweOthers = b.net_balance < 0 ? round2(Math.abs(b.net_balance)) : 0.0
  } else {
    ;[totalOwesByOthers, totalIOweOthers] = getAllPeopleDebtAggregates(conn)
  }

  const bankRow = conn.get(
    'SELECT ROUND(COALESCE(SUM(current_balance), 0.0), 2) AS total FROM bank_accounts WHERE deleted_at IS NULL'
  )

  const kpis = {
    total_income: inc,
    total_expense: exp,
    net_cashflow: netCashflow,
    total_owes_by_others: totalOwesByOthers,
    total_i_owe_others: totalIOweOthers,
    total_bank_balance: Number(bankRow?.total ?? 0),
    total_my_share: Number(totRow?.total_my_share ?? 0),
    total_split_share: Number(totRow?.total_split_share ?? 0),
  }

  let dateExpr = "strftime('%Y-%m', t.transaction_at)"
  if (filters.granularity === 'daily') dateExpr = "strftime('%Y-%m-%d', t.transaction_at)"
  else if (filters.granularity === 'yearly') dateExpr = "strftime('%Y', t.transaction_at)"

  const tsRows = conn.all(
    `SELECT
        ${dateExpr} AS period,
        ROUND(COALESCE(SUM(CASE WHEN t.type = 'INCOME'  THEN t.amount ELSE 0.0 END), 0.0), 2) AS income,
        ROUND(COALESCE(SUM(CASE WHEN t.type = 'EXPENSE' THEN t.amount ELSE 0.0 END), 0.0), 2) AS expense
     FROM transactions t
     JOIN categories c ON t.category_id = c.id
     LEFT JOIN bank_accounts b ON t.bank_account_id = b.id
     LEFT JOIN persons p ON t.paid_by_person_id = p.id
     WHERE ${whereClause}
     GROUP BY period
     ORDER BY period ASC`,
    params
  )
  const timeSeries = tsRows
    .filter((r) => Boolean(r.period))
    .map((r) => {
      const rInc = Number(r.income)
      const rExp = Number(r.expense)
      return { period: r.period, income: rInc, expense: rExp, net: round2(rInc - rExp) }
    })

  const targetType = filters.txType === 'INCOME' ? 'INCOME' : 'EXPENSE'
  const [baseWhere, baseParams] = buildTransactionWhereClause(filters, false)
  const catWhere = `t.type = ? AND ${baseWhere}`
  const catParams = [targetType, ...baseParams]

  const grandRow = conn.get(
    `SELECT ROUND(COALESCE(SUM(t.amount), 0.0), 2) AS grand_total
     FROM transactions t
     JOIN categories c ON t.category_id = c.id
     LEFT JOIN bank_accounts b ON t.bank_account_id = b.id
     LEFT JOIN persons p ON t.paid_by_person_id = p.id
     WHERE ${catWhere}`,
    catParams
  )
  const grandTotal = Number(grandRow?.grand_total ?? 0)

  const catRows = conn.all(
    `SELECT c.id AS category_id, c.name AS category_name,
            ROUND(COALESCE(SUM(t.amount), 0.0), 2) AS total,
            COUNT(t.id) AS tx_count
     FROM transactions t
     JOIN categories c ON t.category_id = c.id
     LEFT JOIN bank_accounts b ON t.bank_account_id = b.id
     LEFT JOIN persons p ON t.paid_by_person_id = p.id
     WHERE ${catWhere}
     GROUP BY c.id, c.name
     ORDER BY total DESC`,
    catParams
  )
  const categoryBreakdown = catRows.map((r) => {
    const tot = Number(r.total)
    return {
      category_id: r.category_id,
      category_name: r.category_name,
      total: tot,
      percentage: grandTotal > 0 ? round2((tot / grandTotal) * 100.0) : 0.0,
      tx_count: Number(r.tx_count),
    }
  })

  const accRows = conn.all(
    `SELECT
        CASE WHEN b.deleted_at IS NULL AND b.id IS NOT NULL THEN b.bank_name ELSE 'Unlinked / Other Paid' END AS account_name,
        ROUND(COALESCE(SUM(t.amount), 0.0), 2) AS total,
        COUNT(t.id) AS tx_count
     FROM transactions t
     JOIN categories c ON t.category_id = c.id
     LEFT JOIN bank_accounts b ON t.bank_account_id = b.id
     LEFT JOIN persons p ON t.paid_by_person_id = p.id
     WHERE ${whereClause}
     GROUP BY account_name
     ORDER BY total DESC`,
    params
  )
  const accountBreakdown = accRows.map((r) => ({
    account_name: r.account_name,
    total: Number(r.total),
    tx_count: Number(r.tx_count),
  }))

  const [recentTransactions] = queryTransactions(conn, filters, 25, 0)

  return {
    filters_applied: {
      granularity: filters.granularity,
      type: filters.txType || 'ALL',
      category_id: filters.categoryId,
      bank_account_id: filters.bankAccountId,
      person_id: filters.personId,
      debt_filter: filters.debtFilter || 'ALL',
      start_date: filters.startDate,
      end_date: filters.endDate,
      sort_by: filters.sortBy,
      sort_order: filters.sortOrder,
    },
    kpis,
    time_series: timeSeries,
    category_breakdown: categoryBreakdown,
    account_breakdown: accountBreakdown,
    recent_transactions: recentTransactions,
  }
}
