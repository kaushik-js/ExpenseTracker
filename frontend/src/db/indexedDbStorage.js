const IDB_NAME = 'ExpenseTrackerLocalDB'
const IDB_VERSION = 1
const STORE_NAME = 'workspace_store'
const DB_BYTES_KEY = 'local_sqlite_db'
const DEVICE_META_KEY = 'device_meta'

const memoryFallback = new Map()

function hasIndexedDb() {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined'
}

function openStoreDb() {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(IDB_NAME, IDB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME)
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error || new Error('Failed to open local IndexedDB storage.'))
  })
}

async function idbGet(key) {
  if (!hasIndexedDb()) {
    return memoryFallback.get(key) ?? null
  }
  const db = await openStoreDb()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const store = tx.objectStore(STORE_NAME)
      const req = store.get(key)
      req.onsuccess = () => resolve(req.result ?? null)
      req.onerror = () => reject(req.error || new Error(`Failed reading key ${key} from IndexedDB.`))
    })
  } finally {
    db.close()
  }
}

async function idbSet(key, value) {
  if (!hasIndexedDb()) {
    memoryFallback.set(key, value)
    return
  }
  const db = await openStoreDb()
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      const store = tx.objectStore(STORE_NAME)
      store.put(value, key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error || new Error(`Failed saving key ${key} to IndexedDB.`))
    })
  } finally {
    db.close()
  }
}

async function idbDelete(key) {
  if (!hasIndexedDb()) {
    memoryFallback.delete(key)
    return
  }
  const db = await openStoreDb()
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      const store = tx.objectStore(STORE_NAME)
      store.delete(key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error || new Error(`Failed deleting key ${key} from IndexedDB.`))
    })
  } finally {
    db.close()
  }
}

export async function loadLocalDbBytes() {
  const data = await idbGet(DB_BYTES_KEY)
  if (!data) return null
  return data instanceof Uint8Array ? data : new Uint8Array(data)
}

export async function saveLocalDbBytes(bytes) {
  const uint8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  await idbSet(DB_BYTES_KEY, uint8)
}

export async function clearLocalDbBytes() {
  await idbDelete(DB_BYTES_KEY)
}

function generateDeviceId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID()
  }
  return `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export async function loadDeviceMeta() {
  const existing = await idbGet(DEVICE_META_KEY)
  if (existing && typeof existing === 'object') {
    return existing
  }
  const created = {
    deviceId: generateDeviceId(),
    syncConfig: null,
    legacyChecked: false,
    updatedAt: new Date().toISOString(),
  }
  await idbSet(DEVICE_META_KEY, created)
  return created
}

export async function saveDeviceMeta(meta) {
  const updated = {
    ...meta,
    updatedAt: new Date().toISOString(),
  }
  await idbSet(DEVICE_META_KEY, updated)
  return updated
}
