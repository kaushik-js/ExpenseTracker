import { loadDeviceMeta, saveDeviceMeta } from './indexedDbStorage.js'
import { localDb } from './localDatabaseManager.js'
import { decryptBytes, deriveSyncCredentials, encryptBytes, generateLinkCode } from './syncCrypto.js'

const SYNC_API_BASE = '/api/v1/sync'

async function parseSyncResponse(res) {
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    const message = body?.error?.message || body?.detail || `Sync request failed (${res.status}).`
    const err = new Error(message)
    err.status = res.status
    err.code = body?.error?.code
    throw err
  }
  return res.json()
}

export class SyncManager {
  constructor({ dbManager = localDb, storage = { loadDeviceMeta, saveDeviceMeta }, fetcher = null } = {}) {
    this._db = dbManager
    this._storage = storage
    this._fetcher = fetcher || (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : null)
    this._listeners = new Set()
    this._remoteUpdateListeners = new Set()
    this._pushTimer = null
    this._state = {
      linked: false,
      status: 'local', // 'local' | 'syncing' | 'synced' | 'conflict' | 'error'
      linkCode: null,
      channelId: null,
      version: 0,
      lastSyncedAt: null,
      error: null,
      dirty: false,
    }
    this._bound = false
  }

  subscribe(listener) {
    this._listeners.add(listener)
    listener(this.getState())
    return () => this._listeners.delete(listener)
  }

  onRemoteDataApplied(listener) {
    this._remoteUpdateListeners.add(listener)
    return () => this._remoteUpdateListeners.delete(listener)
  }

  getState() {
    return { ...this._state }
  }

  _setState(patch) {
    this._state = { ...this._state, ...patch }
    for (const fn of this._listeners) {
      try {
        fn(this.getState())
      } catch {
        // Isolate listener error
      }
    }
  }

  _emitRemoteApplied() {
    for (const fn of this._remoteUpdateListeners) {
      try {
        fn()
      } catch {
        // Isolate listener error
      }
    }
  }

  async init() {
    if (!this._bound) {
      this._bound = true
      this._db.onMutation(({ source }) => {
        if (source === 'sync-pull') return
        if (!this._state.linked) return
        this._setState({ dirty: true })
        this._schedulePush()
      })
    }

    const meta = await this._storage.loadDeviceMeta()
    if (meta.syncConfig && meta.syncConfig.linkCode) {
      this._setState({
        linked: true,
        status: 'synced',
        linkCode: meta.syncConfig.linkCode,
        channelId: meta.syncConfig.channelId,
        version: Number(meta.syncConfig.version || 0),
        lastSyncedAt: meta.syncConfig.lastSyncedAt || null,
        dirty: Boolean(meta.syncConfig.dirty),
        error: null,
      })
      // Background check for updates from other devices
      this.syncIfRemoteNewer().catch(() => {})
    }
    return this.getState()
  }

  _schedulePush() {
    if (this._pushTimer) clearTimeout(this._pushTimer)
    this._pushTimer = setTimeout(() => {
      this.pushCloudSnapshot({ force: false }).catch(() => {})
    }, 350)
  }

  async createNewSyncChannel(customCode = null) {
    const rawCode = customCode && String(customCode).trim() ? customCode : generateLinkCode()
    const creds = await deriveSyncCredentials(rawCode)

    const metaRes = await this._fetcher(`${SYNC_API_BASE}/${creds.channelId}/meta`)
    const metaJson = await parseSyncResponse(metaRes)
    if (metaJson.exists) {
      throw new Error('This Link Code is already active. Use "Join With Link Code" or generate a fresh code.')
    }

    this._setState({ status: 'syncing', error: null })
    const { bytes } = await this._db.exportBackupBytes()
    const encrypted = await encryptBytes(creds.aesKey, bytes)

    const pushRes = await this._fetcher(`${SYNC_API_BASE}/${creds.channelId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: 1,
        expected_version: 0,
        ciphertext_b64: encrypted.ciphertext_b64,
        iv_b64: encrypted.iv_b64,
        owner_token_hash: creds.ownerTokenHash,
        force: false,
      }),
    })
    const pushJson = await parseSyncResponse(pushRes)

    const meta = await this._storage.loadDeviceMeta()
    const syncConfig = {
      linkCode: creds.normalizedCode,
      channelId: creds.channelId,
      version: pushJson.version,
      lastSyncedAt: pushJson.updated_at || new Date().toISOString(),
      dirty: false,
    }
    await this._storage.saveDeviceMeta({ ...meta, syncConfig })

    this._setState({
      linked: true,
      status: 'synced',
      ...syncConfig,
      error: null,
    })
    return this.getState()
  }

  async joinExistingSyncChannel(rawCode) {
    const creds = await deriveSyncCredentials(rawCode)
    this._setState({ status: 'syncing', error: null })

    try {
      const pullRes = await this._fetcher(`${SYNC_API_BASE}/${creds.channelId}`)
      const pulled = await parseSyncResponse(pullRes)
      const plainBytes = await decryptBytes(creds.aesKey, pulled.ciphertext_b64, pulled.iv_b64)

      await this._db.replaceDatabaseBytes(plainBytes, { notifySync: false })

      const meta = await this._storage.loadDeviceMeta()
      const syncConfig = {
        linkCode: creds.normalizedCode,
        channelId: creds.channelId,
        version: pulled.version,
        lastSyncedAt: pulled.updated_at || new Date().toISOString(),
        dirty: false,
      }
      await this._storage.saveDeviceMeta({ ...meta, syncConfig })

      this._setState({
        linked: true,
        status: 'synced',
        ...syncConfig,
        error: null,
      })
      this._emitRemoteApplied()
      return this.getState()
    } catch (err) {
      this._setState({
        status: this._state.linked ? 'error' : 'local',
        error: err.message,
      })
      throw err
    }
  }

  async syncIfRemoteNewer() {
    if (!this._state.linked || !this._state.linkCode || !this._fetcher) return this.getState()
    const creds = await deriveSyncCredentials(this._state.linkCode)
    const metaRes = await this._fetcher(`${SYNC_API_BASE}/${creds.channelId}/meta`)
    const remoteMeta = await parseSyncResponse(metaRes)
    if (!remoteMeta.exists) return this.getState()
    if (Number(remoteMeta.version) > Number(this._state.version)) {
      if (this._state.dirty) {
        this._setState({
          status: 'conflict',
          error: `Another device pushed newer changes (cloud v${remoteMeta.version}). Pull Cloud Copy or Overwrite Cloud.`,
        })
        return this.getState()
      }
      return this.pullCloudSnapshot()
    }
    return this.getState()
  }

  async pullCloudSnapshot() {
    if (!this._state.linked || !this._state.linkCode) {
      throw new Error('This device is not linked to a sync channel.')
    }
    const creds = await deriveSyncCredentials(this._state.linkCode)
    this._setState({ status: 'syncing', error: null })
    try {
      const pullRes = await this._fetcher(`${SYNC_API_BASE}/${creds.channelId}`)
      const pulled = await parseSyncResponse(pullRes)
      const plainBytes = await decryptBytes(creds.aesKey, pulled.ciphertext_b64, pulled.iv_b64)

      await this._db.replaceDatabaseBytes(plainBytes, { notifySync: false })

      const meta = await this._storage.loadDeviceMeta()
      const syncConfig = {
        linkCode: creds.normalizedCode,
        channelId: creds.channelId,
        version: pulled.version,
        lastSyncedAt: pulled.updated_at || new Date().toISOString(),
        dirty: false,
      }
      await this._storage.saveDeviceMeta({ ...meta, syncConfig })
      this._setState({ linked: true, status: 'synced', ...syncConfig, error: null })
      this._emitRemoteApplied()
      return this.getState()
    } catch (err) {
      this._setState({ status: 'error', error: err.message })
      throw err
    }
  }

  async pushCloudSnapshot({ force = false } = {}) {
    if (!this._state.linked || !this._state.linkCode) return null
    const creds = await deriveSyncCredentials(this._state.linkCode)
    this._setState({ status: 'syncing', error: null })

    try {
      const { bytes } = await this._db.exportBackupBytes()
      const encrypted = await encryptBytes(creds.aesKey, bytes)
      const expectedVersion = Number(this._state.version || 0)

      const pushRes = await this._fetcher(`${SYNC_API_BASE}/${creds.channelId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          version: expectedVersion + 1,
          expected_version: expectedVersion,
          ciphertext_b64: encrypted.ciphertext_b64,
          iv_b64: encrypted.iv_b64,
          owner_token_hash: creds.ownerTokenHash,
          force,
        }),
      })
      const pushJson = await parseSyncResponse(pushRes)

      const meta = await this._storage.loadDeviceMeta()
      const syncConfig = {
        linkCode: creds.normalizedCode,
        channelId: creds.channelId,
        version: pushJson.version,
        lastSyncedAt: pushJson.updated_at || new Date().toISOString(),
        dirty: false,
      }
      await this._storage.saveDeviceMeta({ ...meta, syncConfig })
      this._setState({ linked: true, status: 'synced', ...syncConfig, error: null })
      return this.getState()
    } catch (err) {
      const nextStatus = err.status === 409 ? 'conflict' : 'error'
      this._setState({ status: nextStatus, error: err.message })
      throw err
    }
  }

  async unlinkDevice({ deleteRemote = false } = {}) {
    if (this._pushTimer) {
      clearTimeout(this._pushTimer)
      this._pushTimer = null
    }
    if (deleteRemote && this._state.linked && this._state.linkCode && this._fetcher) {
      const creds = await deriveSyncCredentials(this._state.linkCode)
      const delRes = await this._fetcher(`${SYNC_API_BASE}/${creds.channelId}`, {
        method: 'DELETE',
        headers: { 'x-sync-owner-hash': creds.ownerTokenHash },
      })
      await parseSyncResponse(delRes)
    }

    const meta = await this._storage.loadDeviceMeta()
    await this._storage.saveDeviceMeta({ ...meta, syncConfig: null })
    this._setState({
      linked: false,
      status: 'local',
      linkCode: null,
      channelId: null,
      version: 0,
      lastSyncedAt: null,
      dirty: false,
      error: null,
    })
    return this.getState()
  }
}

export const syncManager = new SyncManager()
