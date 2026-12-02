import { DEFAULT_CATEGORIES } from '../schema.js'
import { LocalAppError } from '../sqliteAdapter.js'
import { purgeExpiredBinItems } from './binBackupService.js'

function currencyToSymbol(code) {
  return code === 'USD' ? '$' : '₹'
}

export function getProfileRow(conn) {
  let row = conn.get(
    `SELECT id, name, email, phone, currency, bin_retention_days, created_at, updated_at
     FROM user_profile
     ORDER BY id ASC
     LIMIT 1`
  )
  if (!row) {
    conn.run(
      `INSERT INTO user_profile (id, name, email, phone, currency, bin_retention_days)
       VALUES (1, 'User', '', '', 'INR', 7)`
    )
    row = conn.get(
      `SELECT id, name, email, phone, currency, bin_retention_days, created_at, updated_at
       FROM user_profile
       ORDER BY id ASC
       LIMIT 1`
    )
  }
  return row
}

export function getProfile(conn) {
  const row = getProfileRow(conn)
  return {
    ...row,
    currency_symbol: currencyToSymbol(row.currency),
  }
}

export function updateProfile(conn, data = {}) {
  if (data.name !== undefined && data.name !== null) {
    const cleaned = String(data.name).trim()
    if (!cleaned || cleaned.length > 100) {
      throw new LocalAppError('INVALID_PROFILE', 'Name must be between 1 and 100 characters.', 422)
    }
  }
  if (data.currency !== undefined && data.currency !== null && !['USD', 'INR'].includes(data.currency)) {
    throw new LocalAppError('INVALID_PROFILE', 'Currency must be USD or INR.', 422)
  }
  if (data.bin_retention_days !== undefined && data.bin_retention_days !== null) {
    const days = Number(data.bin_retention_days)
    if (!Number.isInteger(days) || days < 1 || days > 365) {
      throw new LocalAppError('INVALID_PROFILE', 'Recycle Bin Retention Days must be between 1 and 365.', 422)
    }
  }

  return conn.transaction(() => {
    const current = getProfileRow(conn)
    const fields = []
    const values = []

    if (data.name !== undefined && data.name !== null) {
      fields.push('name = ?')
      values.push(String(data.name).trim())
    }
    if (data.email !== undefined && data.email !== null) {
      fields.push('email = ?')
      values.push(String(data.email).trim())
    }
    if (data.phone !== undefined && data.phone !== null) {
      fields.push('phone = ?')
      values.push(String(data.phone).trim())
    }
    if (data.currency !== undefined && data.currency !== null) {
      fields.push('currency = ?')
      values.push(data.currency)
    }
    if (data.bin_retention_days !== undefined && data.bin_retention_days !== null) {
      fields.push('bin_retention_days = ?')
      values.push(Number(data.bin_retention_days))
    }

    let row = current
    if (fields.length > 0) {
      fields.push("updated_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))")
      values.push(current.id)
      const res = conn.run(
        `UPDATE user_profile
         SET ${fields.join(', ')}
         WHERE id = ?
         RETURNING id, name, email, phone, currency, bin_retention_days, created_at, updated_at`,
        values
      )
      row = res.row
      if (data.bin_retention_days !== undefined && data.bin_retention_days !== null) {
        purgeExpiredBinItems(conn, Number(row.bin_retention_days))
      }
    }

    return {
      ...row,
      currency_symbol: currencyToSymbol(row.currency),
    }
  })
}

export function deleteAccount(conn) {
  conn.transaction(() => {
    conn.run('DELETE FROM transaction_splits;')
    conn.run('DELETE FROM transactions;')
    conn.run('DELETE FROM settlements;')
    conn.run('DELETE FROM transfers;')
    conn.run('DELETE FROM bank_accounts;')
    conn.run('DELETE FROM persons;')
    conn.run('DELETE FROM categories;')
    conn.run('DELETE FROM user_profile;')

    for (const [name, type, icon] of DEFAULT_CATEGORIES) {
      conn.run('INSERT OR IGNORE INTO categories (name, type, icon) VALUES (?, ?, ?)', [name, type, icon])
    }
    conn.run(
      `INSERT INTO user_profile (id, name, email, phone, currency, bin_retention_days)
       VALUES (1, 'User', '', '', 'INR', 7)`
    )
  })
  return {
    status: 'deleted',
    message: 'Your user account and all associated financial data have been permanently deleted.',
  }
}
