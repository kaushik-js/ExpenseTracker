const API_BASE = '/api/v1'

export async function apiRequest(path, options = {}) {
  const isFormData = options.body instanceof FormData
  const headers = {
    ...(!isFormData && { 'Content-Type': 'application/json' }),
    ...options.headers,
  }
  const config = {
    ...options,
    headers,
  }
  const res = await fetch(`${API_BASE}${path}`, config)
  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}))
    const msg = errorBody?.error?.message || `Error ${res.status}: ${res.statusText}`
    throw new Error(msg)
  }
  if (res.status === 204) {
    return null
  }
  return res.json()
}

export const api = {
  // User Profile & Preferences
  getProfile: () => apiRequest('/profile'),
  updateProfile: (data) => apiRequest('/profile', { method: 'PATCH', body: JSON.stringify(data) }),

  // Accounts
  getAccounts: () => apiRequest('/accounts'),
  createAccount: (data) => apiRequest('/accounts', { method: 'POST', body: JSON.stringify(data) }),
  updateAccount: (id, data) => apiRequest(`/accounts/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteAccount: (id) => apiRequest(`/accounts/${id}`, { method: 'DELETE' }),

  // Categories
  getCategories: () => apiRequest('/categories'),
  createCategory: (data) => apiRequest('/categories', { method: 'POST', body: JSON.stringify(data) }),
  updateCategory: (id, data) => apiRequest(`/categories/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteCategory: (id) => apiRequest(`/categories/${id}`, { method: 'DELETE' }),

  // Transfers
  getTransfers: (accountId = null) => apiRequest(`/transfers${accountId ? `?account_id=${accountId}` : ''}`),
  createTransfer: (data) => apiRequest('/transfers', { method: 'POST', body: JSON.stringify(data) }),
  deleteTransfer: (id) => apiRequest(`/transfers/${id}`, { method: 'DELETE' }),

  // Persons
  getPersons: (query = '') => apiRequest(`/persons${query ? `?q=${encodeURIComponent(query)}` : ''}`),
  createPerson: (data) => apiRequest('/persons', { method: 'POST', body: JSON.stringify(data) }),
  updatePerson: (id, data) => apiRequest(`/persons/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  getPersonDashboard: (id) => apiRequest(`/persons/${id}/dashboard`),
  deletePerson: (id) => apiRequest(`/persons/${id}`, { method: 'DELETE' }),

  // Transactions
  getTransactions: (params = {}) => {
    const query = new URLSearchParams()
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') query.append(k, v)
    })
    return apiRequest(`/transactions?${query.toString()}`)
  },
  createTransaction: (data) => apiRequest('/transactions', { method: 'POST', body: JSON.stringify(data) }),
  updateTransaction: (id, data) => apiRequest(`/transactions/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteTransaction: (id) => apiRequest(`/transactions/${id}`, { method: 'DELETE' }),

  // Settlements
  createSettlement: (data) => apiRequest('/settlements', { method: 'POST', body: JSON.stringify(data) }),

  // Dashboard
  getDashboard: (params = {}) => {
    const query = new URLSearchParams()
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') query.append(k, v)
    })
    return apiRequest(`/dashboard?${query.toString()}`)
  },

  // Backup & Restore
  downloadBackupUrl: `${API_BASE}/backup/download`,
  restoreBackup: (file) => {
    const formData = new FormData()
    formData.append('file', file)
    return apiRequest('/backup/restore', {
      method: 'POST',
      body: formData,
    })
  },

  // Unified Recycle Bin
  getBin: (entityType = '') =>
    apiRequest(`/bin${entityType ? `?entity_type=${encodeURIComponent(entityType)}` : ''}`),
  restoreBinItem: (entityType, entityId) =>
    apiRequest(`/bin/${entityType}/${entityId}/restore`, { method: 'POST' }),
  permanentDeleteBinItem: (entityType, entityId) =>
    apiRequest(`/bin/${entityType}/${entityId}`, { method: 'DELETE' }),
  emptyBin: () => apiRequest('/bin', { method: 'DELETE' }),
}
