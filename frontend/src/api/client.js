import { ensureBrowserSqliteConfigured } from '../db/browserDbBootstrap.js'
import { localDb } from '../db/localDatabaseManager.js'
import {
  createAccount,
  createTransfer,
  deleteAccount,
  deleteTransfer,
  listAccounts,
  listTransfers,
  updateAccount,
} from '../db/services/accountTransferService.js'
import { emptyBin, listBin, permanentDeleteBinItem, restoreBinItem } from '../db/services/binBackupService.js'
import { createCategory, deleteCategory, getAllCategories, updateCategory } from '../db/services/categoryService.js'
import {
  createPerson,
  createSettlement,
  deletePerson,
  getPersonDashboard,
  searchPersons,
  updatePerson,
} from '../db/services/personSettlementService.js'
import { deleteAccount as deleteProfileData, getProfile, updateProfile } from '../db/services/profileService.js'
import {
  createTransaction,
  deleteTransaction,
  getMainDashboard,
  listTransactions,
  updateTransaction,
} from '../db/services/transactionDashboardService.js'

ensureBrowserSqliteConfigured()

export const api = {
  // Storage & Device metadata
  getStorageStats: () => localDb.getStorageStats(),

  // User Profile & Preferences
  getProfile: () => localDb.query((conn) => getProfile(conn)),
  updateProfile: (data) => localDb.mutate((conn) => updateProfile(conn, data)),
  deleteProfile: () => localDb.mutate((conn) => deleteProfileData(conn)),

  // Accounts
  getAccounts: () => localDb.query((conn) => listAccounts(conn)),
  createAccount: (data) => localDb.mutate((conn) => createAccount(conn, data)),
  updateAccount: (id, data) => localDb.mutate((conn) => updateAccount(conn, Number(id), data)),
  deleteAccount: (id) => localDb.mutate((conn) => deleteAccount(conn, Number(id))),

  // Categories
  getCategories: () => localDb.query((conn) => getAllCategories(conn)),
  createCategory: (data) => localDb.mutate((conn) => createCategory(conn, data)),
  updateCategory: (id, data) => localDb.mutate((conn) => updateCategory(conn, Number(id), data)),
  deleteCategory: (id) => localDb.mutate((conn) => deleteCategory(conn, Number(id))),

  // Transfers
  getTransfers: (accountId = null) =>
    localDb.query((conn) => listTransfers(conn, accountId ? Number(accountId) : null)),
  createTransfer: (data) => localDb.mutate((conn) => createTransfer(conn, data)),
  deleteTransfer: (id) => localDb.mutate((conn) => deleteTransfer(conn, Number(id))),

  // Persons
  getPersons: (query = '') => localDb.query((conn) => searchPersons(conn, query)),
  createPerson: (data) => localDb.mutate((conn) => createPerson(conn, data)),
  updatePerson: (id, data) => localDb.mutate((conn) => updatePerson(conn, Number(id), data)),
  getPersonDashboard: (id) => localDb.query((conn) => getPersonDashboard(conn, Number(id))),
  deletePerson: (id) => localDb.mutate((conn) => deletePerson(conn, Number(id))),

  // Transactions
  getTransactions: (params = {}) => localDb.query((conn) => listTransactions(conn, params)),
  createTransaction: (data) => localDb.mutate((conn) => createTransaction(conn, data)),
  updateTransaction: (id, data) => localDb.mutate((conn) => updateTransaction(conn, Number(id), data)),
  deleteTransaction: (id) => localDb.mutate((conn) => deleteTransaction(conn, Number(id))),

  // Settlements
  createSettlement: (data) => localDb.mutate((conn) => createSettlement(conn, data)),

  // Dashboard
  getDashboard: (params = {}) => localDb.query((conn) => getMainDashboard(conn, params)),

  // Client-Local Backup & Restore
  downloadBackup: async () => {
    const { bytes, filename } = await localDb.exportBackupBytes()
    const blob = new Blob([bytes], { type: 'application/vnd.sqlite3' })
    const url = URL.createObjectURL(blob)
    try {
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    }
    return { filename, byteSize: bytes.byteLength }
  },
  restoreBackup: (file) => localDb.restoreBackupFile(file),

  // Unified Recycle Bin
  getBin: (entityType = '') => localDb.mutate((conn) => listBin(conn, entityType), { notifySync: false }),
  restoreBinItem: (entityType, entityId) =>
    localDb.mutate((conn) => restoreBinItem(conn, entityType, Number(entityId))),
  permanentDeleteBinItem: (entityType, entityId) =>
    localDb.mutate((conn) => permanentDeleteBinItem(conn, entityType, Number(entityId))),
  emptyBin: () => localDb.mutate((conn) => emptyBin(conn)),
}
