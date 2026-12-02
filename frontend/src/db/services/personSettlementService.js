import { LocalAppError, round2 } from '../sqliteAdapter.js'
import { adjustAccountBalance, getAccountById } from './accountTransferService.js'

export function getPersonById(conn, personId) {
  return conn.get(
    `SELECT id, name, phone, email, notes, created_at
     FROM persons
     WHERE id = ? AND deleted_at IS NULL`,
    [personId]
  )
}

export function getPersonBalanceBreakdown(conn, personId) {
  const r1 = conn.get(
    `SELECT ROUND(COALESCE(SUM(s.share_amount), 0.0), 2) AS total
     FROM transaction_splits s
     JOIN transactions t ON s.transaction_id = t.id
     WHERE t.deleted_at IS NULL AND t.paid_by_person_id IS NULL AND s.person_id = ?`,
    [personId]
  )
  const theyOweMe = Number(r1?.total ?? 0)

  const r2 = conn.get(
    `SELECT ROUND(COALESCE(SUM(t.my_share_amount), 0.0), 2) AS total
     FROM transactions t
     WHERE t.deleted_at IS NULL AND t.type = 'EXPENSE' AND t.paid_by_person_id = ?`,
    [personId]
  )
  const iOweThem = Number(r2?.total ?? 0)

  const r3 = conn.get(
    `SELECT ROUND(COALESCE(SUM(amount), 0.0), 2) AS total
     FROM settlements
     WHERE deleted_at IS NULL AND person_id = ? AND direction = 'RECEIVED_FROM_PERSON'`,
    [personId]
  )
  const directSettledByThem = Number(r3?.total ?? 0)

  const r3Inc = conn.get(
    `SELECT ROUND(COALESCE(SUM(t.amount), 0.0), 2) AS total
     FROM transactions t
     WHERE t.deleted_at IS NULL AND t.type = 'INCOME' AND t.paid_by_person_id = ?`,
    [personId]
  )
  const incomeSettledByThem = Number(r3Inc?.total ?? 0)
  const settledByThem = round2(directSettledByThem + incomeSettledByThem)

  const r4 = conn.get(
    `SELECT ROUND(COALESCE(SUM(amount), 0.0), 2) AS total
     FROM settlements
     WHERE deleted_at IS NULL AND person_id = ? AND direction = 'PAID_TO_PERSON'`,
    [personId]
  )
  const settledByMe = Number(r4?.total ?? 0)

  const net = round2((theyOweMe - settledByThem) - (iOweThem - settledByMe))
  return {
    they_owe_me: theyOweMe,
    i_owe_them: iOweThem,
    settled_by_them: settledByThem,
    settled_by_me: settledByMe,
    net_balance: net,
  }
}

export function getAllPeopleDebtAggregates(conn) {
  const persons = conn.all(
    `SELECT id FROM persons WHERE deleted_at IS NULL ORDER BY name ASC`
  )
  let totalOwesByOthers = 0
  let totalIOweOthers = 0

  for (const p of persons) {
    const b = getPersonBalanceBreakdown(conn, p.id)
    if (b.net_balance > 0) {
      totalOwesByOthers = round2(totalOwesByOthers + b.net_balance)
    } else if (b.net_balance < 0) {
      totalIOweOthers = round2(totalIOweOthers + Math.abs(b.net_balance))
    }
  }
  return [totalOwesByOthers, totalIOweOthers]
}

function balanceStatus(net) {
  if (net > 0) return 'OWES_ME'
  if (net < 0) return 'I_OWE'
  return 'SETTLED'
}

export function searchPersons(conn, query = '') {
  const cleaned = String(query || '').trim()
  const rows = cleaned
    ? conn.all(
        `SELECT id, name, phone, email, notes, created_at
         FROM persons
         WHERE deleted_at IS NULL AND (name LIKE ? OR phone LIKE ? OR email LIKE ?)
         ORDER BY name ASC`,
        [`%${cleaned}%`, `%${cleaned}%`, `%${cleaned}%`]
      )
    : conn.all(
        `SELECT id, name, phone, email, notes, created_at
         FROM persons
         WHERE deleted_at IS NULL
         ORDER BY name ASC`
      )

  return rows.map((p) => {
    const b = getPersonBalanceBreakdown(conn, p.id)
    return {
      person: p,
      total_they_owe_me: b.they_owe_me,
      total_i_owe_them: b.i_owe_them,
      total_settled_by_them: b.settled_by_them,
      total_settled_by_me: b.settled_by_me,
      net_balance: b.net_balance,
      status: balanceStatus(b.net_balance),
    }
  })
}

export function createPerson(conn, data) {
  const name = String(data?.name || '').trim()
  if (!name || name.length > 100) {
    throw new LocalAppError('INVALID_PERSON', 'Contact name is required (1–100 chars).', 422)
  }
  return conn.transaction(() => {
    const res = conn.run(
      `INSERT INTO persons (name, phone, email, notes)
       VALUES (?, ?, ?, ?)
       RETURNING id, name, phone, email, notes, created_at`,
      [name, data.phone ?? null, data.email ?? null, data.notes ?? null]
    )
    return res.row
  })
}

export function updatePerson(conn, personId, data) {
  return conn.transaction(() => {
    const existing = getPersonById(conn, personId)
    if (!existing) {
      throw new LocalAppError('PERSON_NOT_FOUND', `Person with ID ${personId} not found.`, 404)
    }

    const fields = []
    const values = []
    if (data.name !== undefined && data.name !== null) {
      const cleaned = String(data.name).trim()
      if (!cleaned) throw new LocalAppError('INVALID_PERSON', 'Contact name cannot be blank.', 422)
      fields.push('name = ?')
      values.push(cleaned)
    }
    if (data.phone !== undefined) {
      fields.push('phone = ?')
      values.push(data.phone)
    }
    if (data.email !== undefined) {
      fields.push('email = ?')
      values.push(data.email)
    }
    if (data.notes !== undefined) {
      fields.push('notes = ?')
      values.push(data.notes)
    }

    if (fields.length === 0) return existing

    values.push(personId)
    const res = conn.run(
      `UPDATE persons
       SET ${fields.join(', ')}
       WHERE id = ? AND deleted_at IS NULL
       RETURNING id, name, phone, email, notes, created_at`,
      values
    )
    return res.row
  })
}

export function deletePerson(conn, personId) {
  conn.transaction(() => {
    const existing = getPersonById(conn, personId)
    if (!existing) {
      throw new LocalAppError('PERSON_NOT_FOUND', `Person with ID ${personId} not found.`, 404)
    }
    const txRef = conn.get(
      `SELECT 1 FROM transactions t
       WHERE t.deleted_at IS NULL
         AND (
           t.paid_by_person_id = ?
           OR EXISTS (SELECT 1 FROM transaction_splits s WHERE s.transaction_id = t.id AND s.person_id = ?)
         )
       LIMIT 1`,
      [personId, personId]
    )
    const settleRef = conn.get(
      'SELECT 1 FROM settlements WHERE deleted_at IS NULL AND person_id = ? LIMIT 1',
      [personId]
    )
    if (txRef || settleRef) {
      throw new LocalAppError(
        'PERSON_IN_USE',
        'Cannot delete person because they are referenced in transactions or settlements.',
        409
      )
    }
    conn.run(
      `UPDATE persons
       SET deleted_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
       WHERE id = ? AND deleted_at IS NULL`,
      [personId]
    )
  })
}

function listSettlementsRows(conn, personId = null) {
  const whereExtra = personId !== null && personId !== undefined ? 'AND s.person_id = ?' : ''
  const params = personId !== null && personId !== undefined ? [personId] : []
  return conn.all(
    `SELECT s.id, s.person_id, p.name AS person_name, s.direction, s.amount,
            CASE WHEN b.deleted_at IS NULL THEN s.bank_account_id ELSE NULL END AS bank_account_id,
            CASE WHEN b.deleted_at IS NULL THEN b.bank_name ELSE NULL END AS bank_name,
            s.settled_at, s.note, s.created_at
     FROM settlements s
     JOIN persons p ON s.person_id = p.id
     LEFT JOIN bank_accounts b ON s.bank_account_id = b.id
     WHERE s.deleted_at IS NULL ${whereExtra}
     ORDER BY s.settled_at DESC, s.id DESC`,
    params
  )
}

export function getPersonDashboard(conn, personId) {
  const person = getPersonById(conn, personId)
  if (!person) {
    throw new LocalAppError('PERSON_NOT_FOUND', `Person with ID ${personId} not found.`, 404)
  }

  const b = getPersonBalanceBreakdown(conn, personId)
  const summary = {
    person,
    total_they_owe_me: b.they_owe_me,
    total_i_owe_them: b.i_owe_them,
    total_settled_by_them: b.settled_by_them,
    total_settled_by_me: b.settled_by_me,
    net_balance: b.net_balance,
    status: balanceStatus(b.net_balance),
  }

  const ledger = []

  const caseA = conn.all(
    `SELECT t.id, t.transaction_at, t.description, t.amount, t.my_share_amount,
            s.share_amount AS person_share
     FROM transactions t
     JOIN transaction_splits s ON s.transaction_id = t.id
     WHERE t.deleted_at IS NULL AND t.paid_by_person_id IS NULL AND s.person_id = ?`,
    [personId]
  )
  for (const r of caseA) {
    ledger.push({
      entry_type: 'TRANSACTION',
      id: r.id,
      timestamp: r.transaction_at,
      description: r.description,
      total_amount: Number(r.amount),
      paid_by: 'SELF',
      person_share: Number(r.person_share),
      my_share: Number(r.my_share_amount),
      direction: null,
      settlement_amount: null,
      note: null,
    })
  }

  const caseB = conn.all(
    `SELECT t.id, t.type, t.transaction_at, t.description, t.amount, t.my_share_amount
     FROM transactions t
     WHERE t.deleted_at IS NULL AND t.paid_by_person_id = ?`,
    [personId]
  )
  for (const r of caseB) {
    if (r.type === 'INCOME') {
      ledger.push({
        entry_type: 'TRANSACTION',
        id: r.id,
        timestamp: r.transaction_at,
        description: `${r.description} (Payment Received)`,
        total_amount: Number(r.amount),
        paid_by: person.name,
        person_share: Number(r.amount),
        my_share: 0.0,
        direction: null,
        settlement_amount: null,
        note: null,
      })
    } else {
      ledger.push({
        entry_type: 'TRANSACTION',
        id: r.id,
        timestamp: r.transaction_at,
        description: r.description,
        total_amount: Number(r.amount),
        paid_by: person.name,
        person_share: round2(Number(r.amount) - Number(r.my_share_amount)),
        my_share: Number(r.my_share_amount),
        direction: null,
        settlement_amount: null,
        note: null,
      })
    }
  }

  const settlements = listSettlementsRows(conn, personId)
  for (const s of settlements) {
    ledger.push({
      entry_type: 'SETTLEMENT',
      id: s.id,
      timestamp: s.settled_at,
      description: `Settlement (${s.direction})`,
      total_amount: Number(s.amount),
      paid_by: s.direction === 'RECEIVED_FROM_PERSON' ? person.name : 'SELF',
      person_share: 0.0,
      my_share: 0.0,
      direction: s.direction,
      settlement_amount: Number(s.amount),
      note: s.note,
    })
  }

  ledger.sort((a, b2) => String(b2.timestamp).localeCompare(String(a.timestamp)))

  return {
    person,
    summary,
    ledger,
  }
}

export function createSettlement(conn, data) {
  const personId = Number(data?.person_id)
  const mode = data?.mode || 'FULL'
  const bankAccountId = data?.bank_account_id !== undefined && data?.bank_account_id !== null ? Number(data.bank_account_id) : null
  const note = data?.note ?? null
  const settledAt = data?.settled_at ?? null

  return conn.transaction(() => {
    const person = getPersonById(conn, personId)
    if (!person) {
      throw new LocalAppError('PERSON_NOT_FOUND', `Person with ID ${personId} does not exist.`, 404)
    }

    if (bankAccountId !== null) {
      const account = getAccountById(conn, bankAccountId)
      if (!account) {
        throw new LocalAppError('ACCOUNT_NOT_FOUND', `Bank account with ID ${bankAccountId} does not exist.`, 404)
      }
    }

    const balance = getPersonBalanceBreakdown(conn, personId)
    const net = balance.net_balance

    if (Math.abs(net) < 0.01) {
      throw new LocalAppError(
        'ALREADY_SETTLED',
        `All shared transactions with ${person.name} are already fully settled.`,
        400
      )
    }

    const direction = net > 0 ? 'RECEIVED_FROM_PERSON' : 'PAID_TO_PERSON'
    const maxOwing = round2(Math.abs(net))

    let settleAmount
    if (mode === 'FULL') {
      settleAmount = maxOwing
    } else {
      const amt = Number(data?.amount)
      if (!Number.isFinite(amt) || amt <= 0) {
        throw new LocalAppError('INVALID_AMOUNT', 'Custom settlement amount must be greater than 0.', 400)
      }
      settleAmount = round2(amt)
      if (settleAmount > maxOwing) {
        throw new LocalAppError(
          'SETTLEMENT_EXCEEDS_OWING',
          `Settlement amount (${settleAmount.toFixed(2)}) cannot exceed the owing amount (${maxOwing.toFixed(2)}).`,
          400
        )
      }
    }

    const inserted = conn.run(
      `INSERT INTO settlements (person_id, direction, amount, bank_account_id, note, settled_at)
       VALUES (?, ?, ROUND(?, 2), ?, ?, COALESCE(?, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')))
       RETURNING id`,
      [personId, direction, settleAmount, bankAccountId, note, settledAt]
    )

    if (bankAccountId) {
      const delta = direction === 'RECEIVED_FROM_PERSON' ? settleAmount : -settleAmount
      adjustAccountBalance(conn, bankAccountId, delta)
    }

    const newBalance = getPersonBalanceBreakdown(conn, personId)
    const fullRow = conn.get(
      `SELECT s.id, s.person_id, p.name AS person_name, s.direction, s.amount,
              CASE WHEN b.deleted_at IS NULL THEN s.bank_account_id ELSE NULL END AS bank_account_id,
              CASE WHEN b.deleted_at IS NULL THEN b.bank_name ELSE NULL END AS bank_name,
              s.settled_at, s.note, s.created_at
       FROM settlements s
       JOIN persons p ON s.person_id = p.id
       LEFT JOIN bank_accounts b ON s.bank_account_id = b.id
       WHERE s.id = ? AND s.deleted_at IS NULL`,
      [inserted.row.id]
    )

    return {
      ...fullRow,
      amount: Number(fullRow.amount),
      updated_net_balance: newBalance.net_balance,
    }
  })
}
