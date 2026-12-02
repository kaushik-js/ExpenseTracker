import { LocalAppError, round2 } from '../sqliteAdapter.js'

const VALID_ACCOUNT_TYPES = new Set(['SAVINGS', 'CHECKING', 'CASH', 'WALLET', 'CREDIT_CARD'])

export function getAccountById(conn, accountId) {
  return conn.get(
    `SELECT id, bank_name, account_number, account_type, current_balance, created_at, updated_at
     FROM bank_accounts
     WHERE id = ? AND deleted_at IS NULL`,
    [accountId]
  )
}

export function adjustAccountBalance(conn, accountId, delta) {
  conn.run(
    `UPDATE bank_accounts
     SET current_balance = ROUND(current_balance + ?, 2),
         updated_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
     WHERE id = ?`,
    [round2(delta), accountId]
  )
}

export function listAccounts(conn) {
  const items = conn.all(
    `SELECT id, bank_name, account_number, account_type, current_balance, created_at, updated_at
     FROM bank_accounts
     WHERE deleted_at IS NULL
     ORDER BY id ASC`
  )
  const totalRow = conn.get(
    'SELECT ROUND(COALESCE(SUM(current_balance), 0.0), 2) AS total FROM bank_accounts WHERE deleted_at IS NULL'
  )
  return {
    items,
    total_balance: Number(totalRow?.total ?? 0),
  }
}

export function createAccount(conn, data) {
  const bankName = String(data?.bank_name || '').trim()
  const accountNumber = String(data?.account_number || '').trim()
  const accountType = data?.account_type || 'SAVINGS'
  const currentBalance = Number(data?.current_balance ?? 0)

  if (!bankName || bankName.length > 100) {
    throw new LocalAppError('INVALID_ACCOUNT', 'Bank / Provider Name is required (1–100 chars).', 422)
  }
  if (accountNumber.length < 2 || accountNumber.length > 50) {
    throw new LocalAppError('INVALID_ACCOUNT', 'Account Number must be between 2 and 50 characters.', 422)
  }
  if (!VALID_ACCOUNT_TYPES.has(accountType)) {
    throw new LocalAppError('INVALID_ACCOUNT', `Invalid account type '${accountType}'.`, 422)
  }
  if (!Number.isFinite(currentBalance)) {
    throw new LocalAppError('INVALID_ACCOUNT', 'Current Balance must be a valid number.', 422)
  }

  return conn.transaction(() => {
    const res = conn.run(
      `INSERT INTO bank_accounts (bank_name, account_number, account_type, current_balance)
       VALUES (?, ?, ?, ROUND(?, 2))
       RETURNING id, bank_name, account_number, account_type, current_balance, created_at, updated_at`,
      [bankName, accountNumber, accountType, currentBalance]
    )
    return res.row
  })
}

export function updateAccount(conn, accountId, data) {
  return conn.transaction(() => {
    const existing = getAccountById(conn, accountId)
    if (!existing) {
      throw new LocalAppError('ACCOUNT_NOT_FOUND', `Bank account with ID ${accountId} not found.`, 404)
    }

    const fields = []
    const values = []

    if (data.bank_name !== undefined && data.bank_name !== null) {
      const bankName = String(data.bank_name).trim()
      if (!bankName) throw new LocalAppError('INVALID_ACCOUNT', 'Bank / Provider Name cannot be blank.', 422)
      fields.push('bank_name = ?')
      values.push(bankName)
    }
    if (data.account_number !== undefined && data.account_number !== null) {
      const accNum = String(data.account_number).trim()
      if (accNum.length < 2) throw new LocalAppError('INVALID_ACCOUNT', 'Account Number must be at least 2 characters.', 422)
      fields.push('account_number = ?')
      values.push(accNum)
    }
    if (data.account_type !== undefined && data.account_type !== null) {
      if (!VALID_ACCOUNT_TYPES.has(data.account_type)) {
        throw new LocalAppError('INVALID_ACCOUNT', `Invalid account type '${data.account_type}'.`, 422)
      }
      fields.push('account_type = ?')
      values.push(data.account_type)
    }
    if (data.current_balance !== undefined && data.current_balance !== null) {
      const bal = Number(data.current_balance)
      if (!Number.isFinite(bal)) throw new LocalAppError('INVALID_ACCOUNT', 'Current Balance must be a number.', 422)
      fields.push('current_balance = ROUND(?, 2)')
      values.push(bal)
    }

    if (fields.length === 0) return existing

    fields.push("updated_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))")
    values.push(accountId)

    const res = conn.run(
      `UPDATE bank_accounts
       SET ${fields.join(', ')}
       WHERE id = ? AND deleted_at IS NULL
       RETURNING id, bank_name, account_number, account_type, current_balance, created_at, updated_at`,
      values
    )
    return res.row
  })
}

export function deleteAccount(conn, accountId) {
  conn.transaction(() => {
    const existing = getAccountById(conn, accountId)
    if (!existing) {
      throw new LocalAppError('ACCOUNT_NOT_FOUND', `Bank account with ID ${accountId} not found.`, 404)
    }
    conn.run(
      `UPDATE bank_accounts
       SET deleted_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
           updated_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
       WHERE id = ? AND deleted_at IS NULL`,
      [accountId]
    )
  })
}

function getTransferById(conn, transferId) {
  return conn.get(
    `SELECT t.id, t.from_account_id,
            CASE WHEN fa.deleted_at IS NULL THEN fa.bank_name ELSE fa.bank_name || ' (In Bin)' END AS from_account_name,
            t.to_account_id,
            CASE WHEN ta.deleted_at IS NULL THEN ta.bank_name ELSE ta.bank_name || ' (In Bin)' END AS to_account_name,
            t.amount, t.transfer_at, t.notes, t.created_at
     FROM transfers t
     JOIN bank_accounts fa ON t.from_account_id = fa.id
     JOIN bank_accounts ta ON t.to_account_id = ta.id
     WHERE t.id = ? AND t.deleted_at IS NULL`,
    [transferId]
  )
}

export function listTransfers(conn, accountId = null, limit = 50, offset = 0) {
  if (accountId !== null && accountId !== undefined) {
    return conn.all(
      `SELECT t.id, t.from_account_id,
              CASE WHEN fa.deleted_at IS NULL THEN fa.bank_name ELSE fa.bank_name || ' (In Bin)' END AS from_account_name,
              t.to_account_id,
              CASE WHEN ta.deleted_at IS NULL THEN ta.bank_name ELSE ta.bank_name || ' (In Bin)' END AS to_account_name,
              t.amount, t.transfer_at, t.notes, t.created_at
       FROM transfers t
       JOIN bank_accounts fa ON t.from_account_id = fa.id
       JOIN bank_accounts ta ON t.to_account_id = ta.id
       WHERE t.deleted_at IS NULL AND (t.from_account_id = ? OR t.to_account_id = ?)
       ORDER BY t.transfer_at DESC, t.id DESC
       LIMIT ? OFFSET ?`,
      [accountId, accountId, limit, offset]
    )
  }
  return conn.all(
    `SELECT t.id, t.from_account_id,
            CASE WHEN fa.deleted_at IS NULL THEN fa.bank_name ELSE fa.bank_name || ' (In Bin)' END AS from_account_name,
            t.to_account_id,
            CASE WHEN ta.deleted_at IS NULL THEN ta.bank_name ELSE ta.bank_name || ' (In Bin)' END AS to_account_name,
            t.amount, t.transfer_at, t.notes, t.created_at
     FROM transfers t
     JOIN bank_accounts fa ON t.from_account_id = fa.id
     JOIN bank_accounts ta ON t.to_account_id = ta.id
     WHERE t.deleted_at IS NULL
     ORDER BY t.transfer_at DESC, t.id DESC
     LIMIT ? OFFSET ?`,
    [limit, offset]
  )
}

export function createTransfer(conn, data) {
  const fromId = Number(data?.from_account_id)
  const toId = Number(data?.to_account_id)
  const amount = round2(data?.amount)
  const transferAt = String(data?.transfer_at || '').trim()
  const notes = data?.notes ?? null

  if (!fromId || !toId) {
    throw new LocalAppError('INVALID_TRANSFER', 'Both From Account and To Account are required.', 422)
  }
  if (fromId === toId) {
    throw new LocalAppError('INVALID_TRANSFER', 'Source account and destination account cannot be the same.', 422)
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new LocalAppError('INVALID_TRANSFER', 'Transfer amount must be greater than 0.', 422)
  }
  if (!transferAt) {
    throw new LocalAppError('INVALID_TRANSFER', 'Transfer Date is required.', 422)
  }

  return conn.transaction(() => {
    const fromAcc = getAccountById(conn, fromId)
    if (!fromAcc) {
      throw new LocalAppError('ACCOUNT_NOT_FOUND', `Source account with ID ${fromId} not found.`, 404)
    }
    const toAcc = getAccountById(conn, toId)
    if (!toAcc) {
      throw new LocalAppError('ACCOUNT_NOT_FOUND', `Destination account with ID ${toId} not found.`, 404)
    }

    adjustAccountBalance(conn, fromId, -amount)
    adjustAccountBalance(conn, toId, amount)

    const inserted = conn.run(
      `INSERT INTO transfers (from_account_id, to_account_id, amount, transfer_at, notes)
       VALUES (?, ?, ROUND(?, 2), ?, ?)
       RETURNING id`,
      [fromId, toId, amount, transferAt, notes]
    )
    return getTransferById(conn, inserted.row.id)
  })
}

export function deleteTransfer(conn, transferId) {
  conn.transaction(() => {
    const existing = getTransferById(conn, transferId)
    if (!existing) {
      throw new LocalAppError('TRANSFER_NOT_FOUND', `Transfer with ID ${transferId} not found.`, 404)
    }
    const amt = Number(existing.amount)
    adjustAccountBalance(conn, existing.from_account_id, amt)
    adjustAccountBalance(conn, existing.to_account_id, -amt)
    conn.run(
      `UPDATE transfers
       SET deleted_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
       WHERE id = ? AND deleted_at IS NULL`,
      [transferId]
    )
  })
}
