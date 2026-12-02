import test from 'node:test'
import assert from 'node:assert/strict'
import initSqlJs from 'sql.js'
import { LocalDatabaseManager } from '../src/db/localDatabaseManager.js'
import { decryptBytes, deriveSyncCredentials, encryptBytes, generateLinkCode } from '../src/db/syncCrypto.js'
import { SyncManager } from '../src/db/syncManager.js'
import { createAccount, createTransfer, listAccounts } from '../src/db/services/accountTransferService.js'
import { emptyBin, listBin, restoreBinItem } from '../src/db/services/binBackupService.js'
import { createCategory, deleteCategory, getAllCategories } from '../src/db/services/categoryService.js'
import {
  createPerson,
  createSettlement,
  getPersonDashboard,
  searchPersons,
} from '../src/db/services/personSettlementService.js'
import { deleteAccount as deleteProfileData, getProfile, updateProfile } from '../src/db/services/profileService.js'
import {
  createTransaction,
  deleteTransaction,
  getMainDashboard,
  listTransactions,
  updateTransaction,
} from '../src/db/services/transactionDashboardService.js'

function createMemoryStorage(initialDeviceId = 'dev-test') {
  let dbBytes = null
  let meta = {
    deviceId: initialDeviceId,
    syncConfig: null,
    legacyChecked: false,
    updatedAt: new Date().toISOString(),
  }
  return {
    async loadLocalDbBytes() {
      return dbBytes
    },
    async saveLocalDbBytes(bytes) {
      dbBytes = new Uint8Array(bytes)
    },
    async loadDeviceMeta() {
      return { ...meta }
    },
    async saveDeviceMeta(next) {
      meta = { ...next }
      return meta
    },
  }
}

async function createTestManager(storage = createMemoryStorage(), migrationFetcher = null) {
  const SQL = await initSqlJs()
  const mgr = new LocalDatabaseManager({
    sqlLoader: async () => SQL,
    storage,
    migrationFetcher,
  })
  await mgr.ensureInitialized()
  return { mgr, storage }
}

test('client-side local SQLite isolates devices and supports full CRUD + splits + INCOME repayment + bin + backup', async () => {
  const storageA = createMemoryStorage('device-a')
  const storageB = createMemoryStorage('device-b')
  const { mgr: dbA } = await createTestManager(storageA)
  const { mgr: dbB } = await createTestManager(storageB)

  // Profile & preferences on Device A
  const initialProfile = await dbA.query((c) => getProfile(c))
  assert.equal(initialProfile.currency, 'INR')
  const updatedProfile = await dbA.mutate((c) =>
    updateProfile(c, { name: 'Alice Local', currency: 'USD', bin_retention_days: 14 })
  )
  assert.equal(updatedProfile.currency_symbol, '$')
  assert.equal(updatedProfile.bin_retention_days, 14)

  // Device B stays completely isolated
  const profileB = await dbB.query((c) => getProfile(c))
  assert.equal(profileB.name, 'User')
  assert.equal(profileB.currency, 'INR')

  // Accounts & Transfers
  const hdfc = await dbA.mutate((c) =>
    createAccount(c, { bank_name: 'HDFC', account_number: '1111', account_type: 'SAVINGS', current_balance: 5000 })
  )
  const card = await dbA.mutate((c) =>
    createAccount(c, { bank_name: 'SBI Card', account_number: '4300', account_type: 'CREDIT_CARD', current_balance: 0 })
  )
  await dbA.mutate((c) =>
    createTransfer(c, { from_account_id: hdfc.id, to_account_id: card.id, amount: 500, transfer_at: '2026-12-01T10:00:00Z' })
  )
  const accs = await dbA.query((c) => listAccounts(c))
  assert.equal(accs.items.find((a) => a.id === hdfc.id).current_balance, 4500)
  assert.equal(accs.items.find((a) => a.id === card.id).current_balance, 500)

  // Categories & Persons
  const cats = await dbA.query((c) => getAllCategories(c))
  const foodCat = cats.find((c) => c.name === 'Food')
  const customCat = await dbA.mutate((c) => createCategory(c, { name: 'Hobbies', type: 'EXPENSE' }))
  assert.equal(customCat.name, 'Hobbies')

  const mohan = await dbA.mutate((c) => createPerson(c, { name: 'Mohan' }))

  // Validation checks
  await assert.rejects(
    () =>
      dbA.mutate((c) =>
        createTransaction(c, {
          type: 'EXPENSE',
          amount: 300,
          my_share_amount: 100,
          description: 'Invalid Split Sum',
          transaction_at: '2026-12-02T10:00:00Z',
          category_id: foodCat.id,
          bank_account_id: hdfc.id,
          splits: [{ person_id: mohan.id, share_amount: 50 }],
        })
      ),
    /must equal Total Amount/
  )

  await assert.rejects(
    () =>
      dbA.mutate((c) =>
        createTransaction(c, {
          type: 'INCOME',
          amount: 150,
          my_share_amount: 150,
          description: 'Missing bank',
          transaction_at: '2026-12-02T10:00:00Z',
          category_id: foodCat.id,
        })
      ),
    /Account \/ Card is required/
  )

  // Split Expense: Self paid 300 (my share 150, Mohan owes 150)
  const dinner = await dbA.mutate((c) =>
    createTransaction(c, {
      type: 'EXPENSE',
      amount: 300,
      my_share_amount: 150,
      description: 'Dinner with Mohan',
      transaction_at: '2026-12-02T12:00:00Z',
      category_id: foodCat.id,
      bank_account_id: hdfc.id,
      splits: [{ person_id: mohan.id, share_amount: 150 }],
    })
  )
  assert.equal(dinner.splits.length, 1)

  // Mohan repays 100 via INCOME transaction
  await dbA.mutate((c) =>
    createTransaction(c, {
      type: 'INCOME',
      amount: 100,
      my_share_amount: 100,
      description: 'Mohan partial payback',
      transaction_at: '2026-12-02T13:00:00Z',
      category_id: foodCat.id,
      bank_account_id: hdfc.id,
      paid_by_person_id: mohan.id,
    })
  )

  const mohanSummary = (await dbA.query((c) => searchPersons(c))).find((s) => s.person.id === mohan.id)
  assert.equal(mohanSummary.net_balance, 50)
  assert.equal(mohanSummary.status, 'OWES_ME')

  // Remaining 50 settled cleanly
  const settled = await dbA.mutate((c) =>
    createSettlement(c, { person_id: mohan.id, mode: 'FULL', bank_account_id: hdfc.id })
  )
  assert.equal(settled.updated_net_balance, 0)

  const personDash = await dbA.query((c) => getPersonDashboard(c, mohan.id))
  assert.equal(personDash.ledger.length, 3)

  // Edit + Soft-delete to Bin + Restore
  const txUpdated = await dbA.mutate((c) =>
    updateTransaction(c, dinner.id, { description: 'Dinner Edited', bank_account_id: hdfc.id, paid_by_person_id: null })
  )
  assert.equal(txUpdated.description, 'Dinner Edited')

  await dbA.mutate((c) => deleteCategory(c, customCat.id))
  const binBefore = await dbA.mutate((c) => listBin(c))
  assert.ok(binBefore.items.some((i) => i.entity_type === 'category' && i.entity_id === customCat.id))
  await dbA.mutate((c) => restoreBinItem(c, 'category', customCat.id))
  assert.ok((await dbA.query((c) => getAllCategories(c))).some((c) => c.id === customCat.id))

  await dbA.mutate((c) => deleteTransaction(c, dinner.id))
  const emptied = await dbA.mutate((c) => emptyBin(c))
  assert.ok(emptied.purged_count >= 1)

  // Dashboard aggregation & Backup/Restore binary roundtrip
  const dash = await dbA.query((c) => getMainDashboard(c))
  assert.equal(dash.kpis.total_income, 100)
  const { bytes } = await dbA.exportBackupBytes()
  assert.ok(bytes.length > 0)

  // Wipe account on Device A then restore exported bytes onto Device B
  await dbA.mutate((c) => deleteProfileData(c))
  assert.equal((await dbA.query((c) => getProfile(c))).name, 'User')

  await dbB.replaceDatabaseBytes(bytes)
  assert.equal((await dbB.query((c) => getProfile(c))).name, 'Alice Local')
  assert.equal((await dbB.query((c) => listTransactions(c))).total_count, 1)
})

test('first new browser claims legacy server DB while second browser stays isolated', async () => {
  const { mgr: sourceMgr } = await createTestManager()
  await sourceMgr.mutate((c) => updateProfile(c, { name: 'Legacy Owner', currency: 'USD' }))
  const { bytes: legacyBytes } = await sourceMgr.exportBackupBytes()

  let claimed = false
  const mockFetch = async (url, opts = {}) => {
    if (url === '/api/v1/migration/legacy-status') {
      return new Response(JSON.stringify({ has_legacy_data: true, claimed }), { status: 200 })
    }
    if (url === '/api/v1/migration/claim-legacy' && opts.method === 'POST') {
      if (claimed) return new Response(JSON.stringify({ detail: 'Already claimed' }), { status: 409 })
      claimed = true
      return new Response(legacyBytes, { status: 200 })
    }
    return new Response('{}', { status: 404 })
  }

  const { mgr: firstClient } = await createTestManager(createMemoryStorage('first'), mockFetch)
  const p1 = await firstClient.query((c) => getProfile(c))
  assert.equal(p1.name, 'Legacy Owner')
  assert.equal((await firstClient.getStorageStats()).legacyImported, true)

  const { mgr: secondClient } = await createTestManager(createMemoryStorage('second'), mockFetch)
  const p2 = await secondClient.query((c) => getProfile(c))
  assert.equal(p2.name, 'User')
  assert.equal((await secondClient.getStorageStats()).legacyImported, false)
})

test('end-to-end encrypted link code sync transfers local SQLite DB between two devices', async () => {
  const code = generateLinkCode()
  const creds = await deriveSyncCredentials(code)
  const enc = await encryptBytes(creds.aesKey, new Uint8Array([1, 2, 3, 4]))
  const dec = await decryptBytes(creds.aesKey, enc.ciphertext_b64, enc.iv_b64)
  assert.deepEqual(Array.from(dec), [1, 2, 3, 4])

  // Simulated relay server
  const relay = new Map()
  const relayFetch = async (url, opts = {}) => {
    const metaMatch = url.match(/^\/api\/v1\/sync\/([0-9a-f]{64})\/meta$/)
    if (metaMatch) {
      const slot = relay.get(metaMatch[1])
      return new Response(
        JSON.stringify(slot ? { exists: true, version: slot.version, updated_at: slot.updated_at } : { exists: false, version: 0 }),
        { status: 200 }
      )
    }
    const chMatch = url.match(/^\/api\/v1\/sync\/([0-9a-f]{64})$/)
    if (chMatch) {
      const cid = chMatch[1]
      if (!opts.method || opts.method === 'GET') {
        const slot = relay.get(cid)
        if (!slot) return new Response(JSON.stringify({ detail: 'Not found' }), { status: 404 })
        return new Response(JSON.stringify({ channel_id: cid, ...slot }), { status: 200 })
      }
      if (opts.method === 'PUT') {
        const body = JSON.parse(opts.body)
        const existing = relay.get(cid)
        if (!existing) {
          relay.set(cid, {
            version: 1,
            ciphertext_b64: body.ciphertext_b64,
            iv_b64: body.iv_b64,
            owner_token_hash: body.owner_token_hash,
            updated_at: new Date().toISOString(),
          })
          return new Response(JSON.stringify({ status: 'synced', version: 1, updated_at: relay.get(cid).updated_at }), {
            status: 200,
          })
        }
        const nextV = existing.version + 1
        relay.set(cid, { ...existing, version: nextV, ciphertext_b64: body.ciphertext_b64, iv_b64: body.iv_b64 })
        return new Response(JSON.stringify({ status: 'synced', version: nextV, updated_at: existing.updated_at }), {
          status: 200,
        })
      }
    }
    return new Response('{}', { status: 404 })
  }

  const { mgr: phoneDb, storage: phoneStorage } = await createTestManager(createMemoryStorage('phone'))
  const { mgr: laptopDb, storage: laptopStorage } = await createTestManager(createMemoryStorage('laptop'))

  await laptopDb.mutate((c) => updateProfile(c, { name: 'Laptop Synced', currency: 'USD' }))
  await laptopDb.mutate((c) =>
    createAccount(c, { bank_name: 'Synced Bank', account_number: '9988', account_type: 'SAVINGS', current_balance: 250 })
  )

  const syncLaptop = new SyncManager({ dbManager: laptopDb, storage: laptopStorage, fetcher: relayFetch })
  const syncPhone = new SyncManager({ dbManager: phoneDb, storage: phoneStorage, fetcher: relayFetch })
  await syncLaptop.init()
  await syncPhone.init()

  const created = await syncLaptop.createNewSyncChannel()
  assert.equal(created.linked, true)
  assert.equal(created.version, 1)

  // Server never holds plaintext SQLite header
  const storedCipher = relay.get(created.channelId).ciphertext_b64
  assert.equal(Buffer.from(storedCipher, 'base64').toString('utf8').includes('SQLite format 3'), false)

  // Phone joins with Link Code and receives exact laptop DB
  await syncPhone.joinExistingSyncChannel(created.linkCode)
  const phoneProfile = await phoneDb.query((c) => getProfile(c))
  assert.equal(phoneProfile.name, 'Laptop Synced')
  assert.equal(phoneProfile.currency, 'USD')
  assert.equal((await phoneDb.query((c) => listAccounts(c))).items[0].bank_name, 'Synced Bank')
})
