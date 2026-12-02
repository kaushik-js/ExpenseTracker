const API_BASE = '/api/v1'

const FIELD_LABEL_MAP = {
  amount: 'Total Amount',
  my_share_amount: 'My Share',
  share_amount: 'Split Share Amount',
  description: 'Description',
  transaction_at: 'Date & Time',
  category_id: 'Category',
  bank_account_id: 'Account / Card',
  paid_by_person_id: 'Paid By',
  from_account_id: 'From Account',
  to_account_id: 'To Account',
  bank_name: 'Bank / Provider Name',
  account_number: 'Account Number',
  bin_retention_days: 'Recycle Bin Retention Days',
}

function formatValidationLoc(loc) {
  if (!Array.isArray(loc)) return ''
  const named = loc.filter(
    (part) => typeof part === 'string' && !['body', 'query', 'path'].includes(part)
  )
  if (named.length === 0) return ''
  const key = named[named.length - 1]
  return FIELD_LABEL_MAP[key] || key.replace(/_/g, ' ')
}

function extractErrorMessage(errorBody, status, statusText) {
  if (errorBody?.error?.message) {
    return errorBody.error.message
  }
  if (Array.isArray(errorBody?.detail) && errorBody.detail.length > 0) {
    return errorBody.detail
      .map((item) => {
        const cleanMsg = String(item?.msg || 'Invalid input.').replace(/^Value error,\s*/i, '')
        const field = formatValidationLoc(item?.loc)
        return field ? `${field}: ${cleanMsg}` : cleanMsg
      })
      .join(' ')
  }
  if (typeof errorBody?.detail === 'string' && errorBody.detail.trim()) {
    return errorBody.detail
  }
  const statusDefaults = {
    400: 'Invalid request. Please check the values you entered.',
    404: 'The requested item could not be found.',
    409: 'This action conflicts with an existing record.',
    422: 'Validation failed. Please verify all fields and try again.',
    500: 'Server error occurred. Please try again shortly.',
  }
  return (
    statusDefaults[status] ||
    `Request failed (${status}${statusText ? `: ${statusText}` : ''}).`
  )
}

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
  let res
  try {
    res = await fetch(`${API_BASE}${path}`, config)
  } catch {
    throw new Error('Unable to connect to the server. Please check your network and try again.')
  }
  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}))
    const msg = extractErrorMessage(errorBody, res.status, res.statusText)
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
  deleteProfile: () => apiRequest('/profile', { method: 'DELETE' }),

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
