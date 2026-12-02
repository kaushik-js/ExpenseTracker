import { LocalAppError } from '../sqliteAdapter.js'

const VALID_TYPES = new Set(['EXPENSE', 'INCOME', 'BOTH'])

export function getAllCategories(conn) {
  return conn.all(
    `SELECT id, name, type, icon
     FROM categories
     WHERE deleted_at IS NULL
     ORDER BY name ASC`
  )
}

export function getCategoryById(conn, categoryId) {
  return conn.get(
    `SELECT id, name, type, icon
     FROM categories
     WHERE id = ? AND deleted_at IS NULL`,
    [categoryId]
  )
}

export function createCategory(conn, data) {
  const name = String(data?.name || '').trim()
  const type = data?.type || 'EXPENSE'
  const icon = data?.icon ?? null

  if (!name || name.length > 50) {
    throw new LocalAppError('INVALID_CATEGORY', 'Category name must be between 1 and 50 characters.', 422)
  }
  if (!VALID_TYPES.has(type)) {
    throw new LocalAppError('INVALID_CATEGORY', `Invalid category type '${type}'.`, 422)
  }

  return conn.transaction(() => {
    try {
      const res = conn.run(
        `INSERT INTO categories (name, type, icon)
         VALUES (?, ?, ?)
         RETURNING id, name, type, icon`,
        [name, type, icon]
      )
      return res.row
    } catch (err) {
      if (String(err.message).toUpperCase().includes('UNIQUE')) {
        throw new LocalAppError('CATEGORY_EXISTS', `Category '${name}' already exists.`, 409)
      }
      throw err
    }
  })
}

export function updateCategory(conn, categoryId, data) {
  return conn.transaction(() => {
    const existing = getCategoryById(conn, categoryId)
    if (!existing) {
      throw new LocalAppError('CATEGORY_NOT_FOUND', `Category with ID ${categoryId} not found.`, 404)
    }

    const fields = []
    const values = []

    if (data.name !== undefined && data.name !== null) {
      const cleaned = String(data.name).trim()
      if (!cleaned) throw new LocalAppError('INVALID_CATEGORY', 'Category name cannot be blank.', 422)
      fields.push('name = ?')
      values.push(cleaned)
    }
    if (data.type !== undefined && data.type !== null) {
      if (!VALID_TYPES.has(data.type)) throw new LocalAppError('INVALID_CATEGORY', 'Invalid category type.', 422)
      fields.push('type = ?')
      values.push(data.type)
    }
    if (data.icon !== undefined) {
      fields.push('icon = ?')
      values.push(data.icon)
    }

    if (fields.length === 0) return existing

    values.push(categoryId)
    try {
      const res = conn.run(
        `UPDATE categories
         SET ${fields.join(', ')}
         WHERE id = ? AND deleted_at IS NULL
         RETURNING id, name, type, icon`,
        values
      )
      return res.row
    } catch (err) {
      if (String(err.message).toUpperCase().includes('UNIQUE')) {
        throw new LocalAppError('CATEGORY_EXISTS', `Category with name '${data.name}' already exists.`, 409)
      }
      throw err
    }
  })
}

export function deleteCategory(conn, categoryId) {
  conn.transaction(() => {
    const existing = getCategoryById(conn, categoryId)
    if (!existing) {
      throw new LocalAppError('CATEGORY_NOT_FOUND', `Category with ID ${categoryId} not found.`, 404)
    }
    const countRow = conn.get(
      'SELECT COUNT(*) AS count FROM transactions WHERE category_id = ? AND deleted_at IS NULL',
      [categoryId]
    )
    const txCount = Number(countRow?.count ?? 0)
    if (txCount > 0) {
      throw new LocalAppError(
        'CATEGORY_IN_USE',
        `Cannot delete category '${existing.name}' because it is used by ${txCount} transaction(s). Reassign them first.`,
        400
      )
    }
    conn.run(
      `UPDATE categories
       SET deleted_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
       WHERE id = ? AND deleted_at IS NULL`,
      [categoryId]
    )
  })
}
