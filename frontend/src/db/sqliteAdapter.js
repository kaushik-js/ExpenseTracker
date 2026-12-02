export class LocalAppError extends Error {
  constructor(code, message, statusCode = 400) {
    super(message)
    this.name = 'LocalAppError'
    this.code = code
    this.statusCode = statusCode
  }
}

export function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100
}

function normalizeParams(params = []) {
  if (!Array.isArray(params)) return []
  return params.map((v) => (v === undefined ? null : v))
}

export class SqlJsConnection {
  constructor(db) {
    this.db = db
    this._txDepth = 0
  }

  all(sql, params = []) {
    const stmt = this.db.prepare(sql)
    try {
      const bound = normalizeParams(params)
      if (bound.length > 0) {
        stmt.bind(bound)
      }
      const rows = []
      while (stmt.step()) {
        rows.push(stmt.getAsObject())
      }
      return rows
    } finally {
      stmt.free()
    }
  }

  get(sql, params = []) {
    const stmt = this.db.prepare(sql)
    try {
      const bound = normalizeParams(params)
      if (bound.length > 0) {
        stmt.bind(bound)
      }
      if (stmt.step()) {
        return stmt.getAsObject()
      }
      return null
    } finally {
      stmt.free()
    }
  }

  run(sql, params = []) {
    const stmt = this.db.prepare(sql)
    try {
      const bound = normalizeParams(params)
      if (bound.length > 0) {
        stmt.bind(bound)
      }
      let returnedRow = null
      while (stmt.step()) {
        if (!returnedRow) {
          returnedRow = stmt.getAsObject()
        }
      }
      return {
        changes: this.db.getRowsModified(),
        row: returnedRow,
      }
    } finally {
      stmt.free()
    }
  }

  execScript(sql) {
    this.db.exec(sql)
  }

  transaction(fn) {
    const isOuter = this._txDepth === 0
    if (isOuter) {
      this.db.exec('BEGIN TRANSACTION;')
    }
    this._txDepth += 1
    try {
      const result = fn()
      this._txDepth -= 1
      if (isOuter) {
        this.db.exec('COMMIT;')
      }
      return result
    } catch (err) {
      this._txDepth -= 1
      if (isOuter) {
        try {
          this.db.exec('ROLLBACK;')
        } catch {
          // Ignore rollback error if transaction was already closed
        }
      }
      throw err
    }
  }

  exportBytes() {
    return this.db.export()
  }

  close() {
    this.db.close()
  }
}

export function openSqlJsConnection(SQL, bytes = null) {
  const db = bytes ? new SQL.Database(bytes) : new SQL.Database()
  db.exec('PRAGMA foreign_keys = ON;')
  return new SqlJsConnection(db)
}
