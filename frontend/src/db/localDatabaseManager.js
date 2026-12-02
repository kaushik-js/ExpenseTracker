import { loadDeviceMeta, loadLocalDbBytes, saveDeviceMeta, saveLocalDbBytes } from './indexedDbStorage.js'
import { initializeDatabaseSchema } from './schema.js'
import { LocalAppError, openSqlJsConnection } from './sqliteAdapter.js'
import { purgeExpiredBinItems, validateAndPrepareBackupConnection } from './services/binBackupService.js'

export class LocalDatabaseManager {
  constructor({ sqlLoader = null, storage = null, migrationFetcher = null } = {}) {
    this._sqlLoader = sqlLoader
    this._storage = storage || {
      loadLocalDbBytes,
      saveLocalDbBytes,
      loadDeviceMeta,
      saveDeviceMeta,
    }
    this._migrationFetcher = migrationFetcher || (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : null)

    this._SQL = null
    this._conn = null
    this._initPromise = null
    this._mutationListeners = new Set()
    this._legacyImported = false
    this._dbByteLength = 0
  }

  setSqlLoader(loader) {
    this._sqlLoader = loader
  }

  onMutation(listener) {
    this._mutationListeners.add(listener)
    return () => this._mutationListeners.delete(listener)
  }

  _emitMutation(source = 'local') {
    for (const fn of this._mutationListeners) {
      try {
        fn({ source, byteLength: this._dbByteLength })
      } catch {
        // Isolate subscriber failures
      }
    }
  }

  async ensureInitialized() {
    if (this._conn) return this._conn
    if (!this._initPromise) {
      this._initPromise = this._initialize().catch((err) => {
        this._initPromise = null
        throw err
      })
    }
    return this._initPromise
  }

  async _tryClaimLegacyServerDb(meta) {
    if (meta.legacyChecked || !this._migrationFetcher) {
      return null
    }

    try {
      const statusRes = await this._migrationFetcher('/api/v1/migration/legacy-status')
      if (!statusRes.ok) {
        await this._storage.saveDeviceMeta({ ...meta, legacyChecked: true })
        return null
      }
      const statusJson = await statusRes.json()
      if (!statusJson?.has_legacy_data || statusJson?.claimed) {
        await this._storage.saveDeviceMeta({ ...meta, legacyChecked: true })
        return null
      }

      const claimRes = await this._migrationFetcher('/api/v1/migration/claim-legacy', {
        method: 'POST',
      })
      await this._storage.saveDeviceMeta({ ...meta, legacyChecked: true })
      if (!claimRes.ok) {
        return null
      }
      const buf = await claimRes.arrayBuffer()
      return new Uint8Array(buf)
    } catch {
      return null
    }
  }

  async _initialize() {
    if (!this._sqlLoader) {
      const mod = await import('sql.js')
      const initFn = mod.default || mod
      this._SQL = await initFn()
    } else {
      this._SQL = await this._sqlLoader()
    }

    const meta = await this._storage.loadDeviceMeta()
    const existingBytes = await this._storage.loadLocalDbBytes()

    if (!existingBytes) {
      const legacyBytes = await this._tryClaimLegacyServerDb(meta)
      if (legacyBytes) {
        const candidate = validateAndPrepareBackupConnection(this._SQL, legacyBytes)
        const normalizedBytes = candidate.exportBytes()
        await this._storage.saveLocalDbBytes(normalizedBytes)
        this._conn = candidate
        this._dbByteLength = normalizedBytes.byteLength
        this._legacyImported = true
        return this._conn
      }
    } else if (!meta.legacyChecked) {
      await this._storage.saveDeviceMeta({ ...meta, legacyChecked: true })
    }

    const conn = openSqlJsConnection(this._SQL, existingBytes)
    initializeDatabaseSchema(conn, { seedDefaults: !existingBytes })
    conn.transaction(() => {
      purgeExpiredBinItems(conn)
    })

    const bytes = conn.exportBytes()
    await this._storage.saveLocalDbBytes(bytes)
    this._conn = conn
    this._dbByteLength = bytes.byteLength
    return this._conn
  }

  async persist() {
    if (!this._conn) return 0
    const bytes = this._conn.exportBytes()
    await this._storage.saveLocalDbBytes(bytes)
    this._dbByteLength = bytes.byteLength
    return bytes.byteLength
  }

  async query(fn) {
    const conn = await this.ensureInitialized()
    return fn(conn)
  }

  async mutate(fn, { notifySync = true } = {}) {
    const conn = await this.ensureInitialized()
    const result = fn(conn)
    await this.persist()
    if (notifySync) {
      this._emitMutation('local')
    }
    return result
  }

  async exportBackupBytes() {
    const conn = await this.ensureInitialized()
    const bytes = conn.exportBytes()
    const now = new Date()
    const pad = (n) => String(n).padStart(2, '0')
    const ts = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}_${pad(
      now.getUTCHours()
    )}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}`
    return {
      bytes,
      filename: `expense_tracker_backup_${ts}.db`,
    }
  }

  async restoreBackupFile(file) {
    if (!file || !file.name || !/\.(db|sqlite|sqlite3)$/i.test(file.name)) {
      throw new LocalAppError(
        'INVALID_FILE_TYPE',
        'Uploaded file must be a SQLite database file (.db, .sqlite, .sqlite3).',
        400
      )
    }
    const buf = await file.arrayBuffer()
    await this.replaceDatabaseBytes(new Uint8Array(buf), { notifySync: true })
    return {
      status: 'success',
      message: 'Local database restored successfully.',
      restored_at: new Date().toISOString(),
    }
  }

  async replaceDatabaseBytes(bytes, { notifySync = true } = {}) {
    await this.ensureInitialized()
    const nextConn = validateAndPrepareBackupConnection(this._SQL, bytes)
    const exported = nextConn.exportBytes()

    if (this._conn) {
      try {
        this._conn.close()
      } catch {
        // Ignore close errors
      }
    }
    this._conn = nextConn
    await this._storage.saveLocalDbBytes(exported)
    this._dbByteLength = exported.byteLength
    this._emitMutation(notifySync ? 'restore' : 'sync-pull')
  }

  async getStorageStats() {
    await this.ensureInitialized()
    const meta = await this._storage.loadDeviceMeta()
    return {
      deviceId: meta.deviceId,
      byteSize: this._dbByteLength,
      legacyImported: this._legacyImported,
      syncConfig: meta.syncConfig || null,
    }
  }
}

export const localDb = new LocalDatabaseManager()
