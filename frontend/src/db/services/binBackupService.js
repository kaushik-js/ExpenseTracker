import { REQUIRED_BACKUP_TABLES, migrateSchemaIfNeeded } from '../schema.js'
import { LocalAppError, openSqlJsConnection } from '../sqliteAdapter.js'
import { adjustAccountBalance } from './accountTransferService.js'
import { applyBankBalanceDelta } from './transactionDashboardService.js'

function formatUtcIso(date) {
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z')
}

function getRetentionDays(conn) {
  const row = conn.get('SELECT bin_retention_days FROM user_profile ORDER BY id ASC LIMIT 1')
  return row ? Number(row.bin_retention_days || 7) : 7
}

export function purgeExpiredBinItems(conn, retentionDays = null) {
  const days = retentionDays ?? getRetentionDays(conn)
  const cutoffDate = new Date(Date.now() - days * 86400 * 1000)
  const cutoff = formatUtcIso(cutoffDate)
  let purged = 0

  purged += conn.run('DELETE FROM transactions WHERE deleted_at IS NOT NULL AND deleted_at <= ?', [cutoff]).changes
  purged += conn.run('DELETE FROM settlements WHERE deleted_at IS NOT NULL AND deleted_at <= ?', [cutoff]).changes
  purged += conn.run('DELETE FROM transfers WHERE deleted_at IS NOT NULL AND deleted_at <= ?', [cutoff]).changes

  const expAccounts = conn.all(
    'SELECT id FROM bank_accounts WHERE deleted_at IS NOT NULL AND deleted_at <= ?',
    [cutoff]
  )
  for (const row of expAccounts) {
    conn.run('DELETE FROM transfers WHERE from_account_id = ? OR to_account_id = ?', [row.id, row.id])
    purged += conn.run('DELETE FROM bank_accounts WHERE id = ?', [row.id]).changes
  }

  const expPersons = conn.all(
    'SELECT id FROM persons WHERE deleted_at IS NOT NULL AND deleted_at <= ?',
    [cutoff]
  )
  for (const row of expPersons) {
    const inUse = conn.get(
      `SELECT 1 FROM transactions WHERE paid_by_person_id = ?
       UNION ALL
       SELECT 1 FROM transaction_splits WHERE person_id = ?
       UNION ALL
       SELECT 1 FROM settlements WHERE person_id = ?
       LIMIT 1`,
      [row.id, row.id, row.id]
    )
    if (!inUse) {
      purged += conn.run('DELETE FROM persons WHERE id = ?', [row.id]).changes
    }
  }

  const expCategories = conn.all(
    'SELECT id FROM categories WHERE deleted_at IS NOT NULL AND deleted_at <= ?',
    [cutoff]
  )
  for (const row of expCategories) {
    const inUse = conn.get('SELECT 1 FROM transactions WHERE category_id = ? LIMIT 1', [row.id])
    if (!inUse) {
      purged += conn.run('DELETE FROM categories WHERE id = ?', [row.id]).changes
    }
  }

  return purged
}

function computeExpiry(deletedAt, retentionDays) {
  const nowMs = Date.now()
  const deletedMs = Date.parse(deletedAt)
  const expiresMs = deletedMs + retentionDays * 86400 * 1000
  const remainingSecs = (expiresMs - nowMs) / 1000
  const daysRemaining = Math.max(0, Math.ceil(remainingSecs / 86400))
  return [formatUtcIso(new Date(expiresMs)), daysRemaining]
}

export function listBin(conn, entityType = '') {
  const retentionDays = getRetentionDays(conn)
  let autoPurgedCount = 0
  conn.transaction(() => {
    autoPurgedCount = purgeExpiredBinItems(conn, retentionDays)
  })

  const filterType = entityType || null
  const items = []
  const addItem = (etype, eid, title, subtitle, deletedAt, amount = null) => {
    const [expiresAt, daysRemaining] = computeExpiry(deletedAt, retentionDays)
    items.push({
      entity_type: etype,
      entity_id: eid,
      title,
      subtitle,
      amount,
      deleted_at: deletedAt,
      expires_at: expiresAt,
      days_remaining: daysRemaining,
    })
  }

  if (!filterType || filterType === 'transaction') {
    const rows = conn.all(
      `SELECT t.id, t.type, t.amount, t.description, t.transaction_at, t.deleted_at,
              c.name AS category_name, p.name AS paid_by_name
       FROM transactions t
       JOIN categories c ON t.category_id = c.id
       LEFT JOIN persons p ON t.paid_by_person_id = p.id
       WHERE t.deleted_at IS NOT NULL`
    )
    for (const r of rows) {
      const payer = r.paid_by_name || 'Self'
      addItem(
        'transaction',
        r.id,
        r.description,
        `${r.type} • ${r.category_name} • Paid by ${payer} • ${String(r.transaction_at).slice(0, 10)}`,
        r.deleted_at,
        Number(r.amount)
      )
    }
  }

  if (!filterType || filterType === 'person') {
    const rows = conn.all(
      'SELECT id, name, phone, email, deleted_at FROM persons WHERE deleted_at IS NOT NULL'
    )
    for (const r of rows) {
      const details = [r.phone, r.email].filter(Boolean)
      addItem('person', r.id, r.name, details.length > 0 ? details.join(' • ') : 'Contact profile', r.deleted_at)
    }
  }

  if (!filterType || filterType === 'category') {
    const rows = conn.all(
      'SELECT id, name, type, icon, deleted_at FROM categories WHERE deleted_at IS NOT NULL'
    )
    for (const r of rows) {
      addItem('category', r.id, r.name, `Category (${r.type})`, r.deleted_at)
    }
  }

  if (!filterType || filterType === 'account') {
    const rows = conn.all(
      `SELECT id, bank_name, account_number, account_type, current_balance, deleted_at
       FROM bank_accounts WHERE deleted_at IS NOT NULL`
    )
    for (const r of rows) {
      addItem(
        'account',
        r.id,
        `${r.bank_name} (${r.account_number})`,
        `Account (${r.account_type})`,
        r.deleted_at,
        Number(r.current_balance)
      )
    }
  }

  if (!filterType || filterType === 'settlement') {
    const rows = conn.all(
      `SELECT s.id, s.direction, s.amount, s.settled_at, s.note, s.deleted_at, p.name AS person_name
       FROM settlements s
       JOIN persons p ON s.person_id = p.id
       WHERE s.deleted_at IS NOT NULL`
    )
    for (const r of rows) {
      const dirLabel =
        r.direction === 'RECEIVED_FROM_PERSON'
          ? `Received from ${r.person_name}`
          : `Paid to ${r.person_name}`
      let subtitle = `${dirLabel} • ${String(r.settled_at).slice(0, 10)}`
      if (r.note) subtitle += ` • ${r.note}`
      addItem('settlement', r.id, `Settlement: ${r.person_name}`, subtitle, r.deleted_at, Number(r.amount))
    }
  }

  if (!filterType || filterType === 'transfer') {
    const rows = conn.all(
      `SELECT t.id, t.amount, t.transfer_at, t.notes, t.deleted_at,
              fa.bank_name AS from_name, ta.bank_name AS to_name
       FROM transfers t
       JOIN bank_accounts fa ON t.from_account_id = fa.id
       JOIN bank_accounts ta ON t.to_account_id = ta.id
       WHERE t.deleted_at IS NOT NULL`
    )
    for (const r of rows) {
      let subtitle = `Transfer • ${String(r.transfer_at).slice(0, 10)}`
      if (r.notes) subtitle += ` • ${r.notes}`
      addItem('transfer', r.id, `${r.from_name} → ${r.to_name}`, subtitle, r.deleted_at, Number(r.amount))
    }
  }

  items.sort((a, b) => {
    const cmp = String(b.deleted_at).localeCompare(String(a.deleted_at))
    return cmp !== 0 ? cmp : Number(b.entity_id) - Number(a.entity_id)
  })

  return {
    items,
    total_count: items.length,
    retention_days: retentionDays,
    auto_purged_count: autoPurgedCount,
  }
}

export function restoreBinItem(conn, entityType, entityId) {
  const id = Number(entityId)
  conn.transaction(() => {
    if (entityType === 'transaction') {
      const tx = conn.get('SELECT * FROM transactions WHERE id = ? AND deleted_at IS NOT NULL', [id])
      if (!tx) throw new LocalAppError('BIN_ITEM_NOT_FOUND', `Transaction #${id} not found in bin.`, 404)

      const cat = conn.get('SELECT name, deleted_at FROM categories WHERE id = ?', [tx.category_id])
      if (!cat || cat.deleted_at !== null) {
        throw new LocalAppError(
          'DEPENDENCY_IN_BIN',
          `Restore category '${cat ? cat.name : tx.category_id}' from the bin first.`,
          400
        )
      }

      if (tx.paid_by_person_id !== null) {
        const payer = conn.get('SELECT name, deleted_at FROM persons WHERE id = ?', [tx.paid_by_person_id])
        if (!payer || payer.deleted_at !== null) {
          throw new LocalAppError(
            'DEPENDENCY_IN_BIN',
            `Restore contact '${payer ? payer.name : tx.paid_by_person_id}' from the bin first.`,
            400
          )
        }
      }

      const splits = conn.all(
        `SELECT s.person_id, p.name, p.deleted_at
         FROM transaction_splits s
         JOIN persons p ON s.person_id = p.id
         WHERE s.transaction_id = ?`,
        [id]
      )
      for (const s of splits) {
        if (s.deleted_at !== null) {
          throw new LocalAppError('DEPENDENCY_IN_BIN', `Restore split contact '${s.name}' from the bin first.`, 400)
        }
      }

      let bankId = tx.bank_account_id
      if (bankId !== null) {
        const acc = conn.get('SELECT bank_name, deleted_at FROM bank_accounts WHERE id = ?', [bankId])
        if (!acc) {
          conn.run('UPDATE transactions SET bank_account_id = NULL WHERE id = ?', [id])
          bankId = null
        } else if (acc.deleted_at !== null) {
          throw new LocalAppError('DEPENDENCY_IN_BIN', `Restore account '${acc.bank_name}' from the bin first.`, 400)
        }
      }

      conn.run(
        `UPDATE transactions
         SET deleted_at = NULL, updated_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
         WHERE id = ?`,
        [id]
      )
      applyBankBalanceDelta(conn, {
        bankAccountId: bankId,
        txType: tx.type,
        amount: Number(tx.amount),
        paidByPersonId: tx.paid_by_person_id,
        isReversal: false,
      })
    } else if (entityType === 'account') {
      const res = conn.run(
        `UPDATE bank_accounts
         SET deleted_at = NULL, updated_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
         WHERE id = ? AND deleted_at IS NOT NULL`,
        [id]
      )
      if (res.changes === 0) throw new LocalAppError('BIN_ITEM_NOT_FOUND', `Account #${id} not found in bin.`, 404)
    } else if (entityType === 'person') {
      const res = conn.run('UPDATE persons SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL', [id])
      if (res.changes === 0) throw new LocalAppError('BIN_ITEM_NOT_FOUND', `Contact #${id} not found in bin.`, 404)
    } else if (entityType === 'category') {
      const cat = conn.get('SELECT name FROM categories WHERE id = ? AND deleted_at IS NOT NULL', [id])
      if (!cat) throw new LocalAppError('BIN_ITEM_NOT_FOUND', `Category #${id} not found in bin.`, 404)
      const dup = conn.get(
        'SELECT 1 FROM categories WHERE name = ? AND deleted_at IS NULL AND id != ?',
        [cat.name, id]
      )
      if (dup) {
        throw new LocalAppError('CATEGORY_EXISTS', `An active category named '${cat.name}' already exists.`, 409)
      }
      conn.run('UPDATE categories SET deleted_at = NULL WHERE id = ?', [id])
    } else if (entityType === 'settlement') {
      const s = conn.get('SELECT * FROM settlements WHERE id = ? AND deleted_at IS NOT NULL', [id])
      if (!s) throw new LocalAppError('BIN_ITEM_NOT_FOUND', `Settlement #${id} not found in bin.`, 404)
      const person = conn.get('SELECT name, deleted_at FROM persons WHERE id = ?', [s.person_id])
      if (!person || person.deleted_at !== null) {
        throw new LocalAppError(
          'DEPENDENCY_IN_BIN',
          `Restore contact '${person ? person.name : s.person_id}' from the bin first.`,
          400
        )
      }
      let bankId = s.bank_account_id
      if (bankId !== null) {
        const acc = conn.get('SELECT bank_name, deleted_at FROM bank_accounts WHERE id = ?', [bankId])
        if (!acc) {
          conn.run('UPDATE settlements SET bank_account_id = NULL WHERE id = ?', [id])
          bankId = null
        } else if (acc.deleted_at !== null) {
          throw new LocalAppError('DEPENDENCY_IN_BIN', `Restore account '${acc.bank_name}' from the bin first.`, 400)
        }
      }
      conn.run('UPDATE settlements SET deleted_at = NULL WHERE id = ?', [id])
      if (bankId) {
        const amt = Number(s.amount)
        adjustAccountBalance(conn, bankId, s.direction === 'RECEIVED_FROM_PERSON' ? amt : -amt)
      }
    } else if (entityType === 'transfer') {
      const tr = conn.get('SELECT * FROM transfers WHERE id = ? AND deleted_at IS NOT NULL', [id])
      if (!tr) throw new LocalAppError('BIN_ITEM_NOT_FOUND', `Transfer #${id} not found in bin.`, 404)
      const fromAcc = conn.get('SELECT bank_name, deleted_at FROM bank_accounts WHERE id = ?', [tr.from_account_id])
      const toAcc = conn.get('SELECT bank_name, deleted_at FROM bank_accounts WHERE id = ?', [tr.to_account_id])
      if (!fromAcc || fromAcc.deleted_at !== null) {
        throw new LocalAppError(
          'DEPENDENCY_IN_BIN',
          `Restore source account '${fromAcc ? fromAcc.bank_name : tr.from_account_id}' from the bin first.`,
          400
        )
      }
      if (!toAcc || toAcc.deleted_at !== null) {
        throw new LocalAppError(
          'DEPENDENCY_IN_BIN',
          `Restore destination account '${toAcc ? toAcc.bank_name : tr.to_account_id}' from the bin first.`,
          400
        )
      }
      conn.run('UPDATE transfers SET deleted_at = NULL WHERE id = ?', [id])
      const amt = Number(tr.amount)
      adjustAccountBalance(conn, tr.from_account_id, -amt)
      adjustAccountBalance(conn, tr.to_account_id, amt)
    } else {
      throw new LocalAppError('INVALID_ENTITY', `Unsupported bin item type '${entityType}'.`, 400)
    }
  })

  const label = entityType.charAt(0).toUpperCase() + entityType.slice(1)
  return {
    status: 'restored',
    message: `${label} #${id} restored successfully.`,
    purged_count: 0,
  }
}

export function permanentDeleteBinItem(conn, entityType, entityId) {
  const id = Number(entityId)
  conn.transaction(() => {
    if (entityType === 'transaction') {
      const res = conn.run('DELETE FROM transactions WHERE id = ? AND deleted_at IS NOT NULL', [id])
      if (res.changes === 0) throw new LocalAppError('BIN_ITEM_NOT_FOUND', `Transaction #${id} not found in bin.`, 404)
    } else if (entityType === 'settlement') {
      const res = conn.run('DELETE FROM settlements WHERE id = ? AND deleted_at IS NOT NULL', [id])
      if (res.changes === 0) throw new LocalAppError('BIN_ITEM_NOT_FOUND', `Settlement #${id} not found in bin.`, 404)
    } else if (entityType === 'transfer') {
      const res = conn.run('DELETE FROM transfers WHERE id = ? AND deleted_at IS NOT NULL', [id])
      if (res.changes === 0) throw new LocalAppError('BIN_ITEM_NOT_FOUND', `Transfer #${id} not found in bin.`, 404)
    } else if (entityType === 'account') {
      const acc = conn.get('SELECT id FROM bank_accounts WHERE id = ? AND deleted_at IS NOT NULL', [id])
      if (!acc) throw new LocalAppError('BIN_ITEM_NOT_FOUND', `Account #${id} not found in bin.`, 404)
      conn.run('DELETE FROM transfers WHERE from_account_id = ? OR to_account_id = ?', [id, id])
      conn.run('DELETE FROM bank_accounts WHERE id = ?', [id])
    } else if (entityType === 'person') {
      const person = conn.get('SELECT id FROM persons WHERE id = ? AND deleted_at IS NOT NULL', [id])
      if (!person) throw new LocalAppError('BIN_ITEM_NOT_FOUND', `Contact #${id} not found in bin.`, 404)
      try {
        conn.run('DELETE FROM persons WHERE id = ?', [id])
      } catch {
        throw new LocalAppError(
          'DEPENDENCY_IN_BIN',
          'A deleted transaction or settlement in the bin still references this contact. Permanently delete those first.',
          409
        )
      }
    } else if (entityType === 'category') {
      const cat = conn.get('SELECT id FROM categories WHERE id = ? AND deleted_at IS NOT NULL', [id])
      if (!cat) throw new LocalAppError('BIN_ITEM_NOT_FOUND', `Category #${id} not found in bin.`, 404)
      try {
        conn.run('DELETE FROM categories WHERE id = ?', [id])
      } catch {
        throw new LocalAppError(
          'DEPENDENCY_IN_BIN',
          'A deleted transaction in the bin still uses this category. Permanently delete that transaction first.',
          409
        )
      }
    } else {
      throw new LocalAppError('INVALID_ENTITY', `Unsupported bin item type '${entityType}'.`, 400)
    }
  })

  const label = entityType.charAt(0).toUpperCase() + entityType.slice(1)
  return {
    status: 'deleted',
    message: `${label} #${id} permanently deleted.`,
    purged_count: 1,
  }
}

export function emptyBin(conn) {
  let purged = 0
  conn.transaction(() => {
    purged += conn.run('DELETE FROM transactions WHERE deleted_at IS NOT NULL').changes
    purged += conn.run('DELETE FROM settlements WHERE deleted_at IS NOT NULL').changes
    purged += conn.run('DELETE FROM transfers WHERE deleted_at IS NOT NULL').changes

    const binnedAccs = conn.all('SELECT id FROM bank_accounts WHERE deleted_at IS NOT NULL')
    for (const r of binnedAccs) {
      conn.run('DELETE FROM transfers WHERE from_account_id = ? OR to_account_id = ?', [r.id, r.id])
      purged += conn.run('DELETE FROM bank_accounts WHERE id = ?', [r.id]).changes
    }

    const binnedPersons = conn.all('SELECT id FROM persons WHERE deleted_at IS NOT NULL')
    for (const r of binnedPersons) {
      try {
        purged += conn.run('DELETE FROM persons WHERE id = ?', [r.id]).changes
      } catch {
        // Skip contacts still referenced by remaining rows
      }
    }

    const binnedCats = conn.all('SELECT id FROM categories WHERE deleted_at IS NOT NULL')
    for (const r of binnedCats) {
      try {
        purged += conn.run('DELETE FROM categories WHERE id = ?', [r.id]).changes
      } catch {
        // Skip categories still referenced by remaining rows
      }
    }
  })

  return {
    status: 'emptied',
    message: `Permanently deleted ${purged} item(s) from the bin.`,
    purged_count: purged,
  }
}

export function validateAndPrepareBackupConnection(SQL, bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 16) {
    throw new LocalAppError('CORRUPT_DATABASE', 'The uploaded file is not a valid SQLite database.', 400)
  }
  const header = new TextDecoder().decode(bytes.slice(0, 15))
  if (header !== 'SQLite format 3') {
    throw new LocalAppError('CORRUPT_DATABASE', 'The uploaded file is not a valid SQLite database.', 400)
  }

  let candidate
  try {
    candidate = openSqlJsConnection(SQL, bytes)
    const tables = new Set(
      candidate.all("SELECT name FROM sqlite_master WHERE type='table'").map((r) => r.name)
    )
    const missing = REQUIRED_BACKUP_TABLES.filter((t) => !tables.has(t))
    if (missing.length > 0) {
      throw new LocalAppError(
        'INVALID_SCHEMA',
        `The uploaded database is missing required tables: ${missing.join(', ')}.`,
        400
      )
    }
    migrateSchemaIfNeeded(candidate)
    candidate.transaction(() => {
      purgeExpiredBinItems(candidate)
    })
    return candidate
  } catch (err) {
    if (candidate) {
      try {
        candidate.close()
      } catch {
        // Ignore
      }
    }
    if (err instanceof LocalAppError) throw err
    throw new LocalAppError('CORRUPT_DATABASE', 'The uploaded file is not a valid SQLite database.', 400)
  }
}
