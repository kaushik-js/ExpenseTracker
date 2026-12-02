import React, { createContext, useContext, useState, useEffect, useCallback } from 'react'
import { api } from '../api/client'
import { localDb } from '../db/localDatabaseManager'

const CurrencyContext = createContext({
  profile: null,
  currency: 'INR',
  currencySymbol: '₹',
  formatAmount: (amount) => `₹${parseFloat(amount || 0).toFixed(2)}`,
  updateProfile: async () => {},
  deleteAccount: async () => {},
  reloadProfile: async () => {},
  refreshStorageStats: async () => {},
  storageStats: null,
  dbRevision: 0,
  loading: true,
})

export function CurrencyProvider({ children }) {
  const [profile, setProfile] = useState(null)
  const [storageStats, setStorageStats] = useState(null)
  const [dbRevision, setDbRevision] = useState(0)
  const [loading, setLoading] = useState(true)

  const refreshStorageStats = useCallback(async () => {
    try {
      const stats = await api.getStorageStats()
      setStorageStats(stats)
    } catch {
      // Ignore stats error
    }
  }, [])

  const loadProfile = useCallback(async () => {
    try {
      const data = await api.getProfile()
      setProfile(data)
      await refreshStorageStats()
    } catch (err) {
      console.error('Failed to load user profile:', err)
    } finally {
      setLoading(false)
    }
  }, [refreshStorageStats])

  useEffect(() => {
    let mounted = true
    const unsubMutate = localDb.onMutation(() => {
      if (mounted) refreshStorageStats()
    })
    loadProfile()
    return () => {
      mounted = false
      unsubMutate()
    }
  }, [loadProfile, refreshStorageStats])

  const updateProfile = async (updates) => {
    const updated = await api.updateProfile(updates)
    setProfile(updated)
    return updated
  }

  const deleteAccount = async () => {
    const res = await api.deleteProfile()
    await loadProfile()
    setDbRevision((r) => r + 1)
    return res
  }

  const currencySymbol = profile?.currency_symbol || (profile?.currency === 'USD' ? '$' : '₹')

  const formatAmount = (amount) => {
    const val = parseFloat(amount || 0).toFixed(2)
    return `${currencySymbol}${val}`
  }

  return (
    <CurrencyContext.Provider
      value={{
        profile,
        currency: profile?.currency || 'INR',
        currencySymbol,
        formatAmount,
        updateProfile,
        deleteAccount,
        reloadProfile: loadProfile,
        refreshStorageStats,
        storageStats,
        dbRevision,
        loading,
      }}
    >
      {children}
    </CurrencyContext.Provider>
  )
}

export function useCurrency() {
  return useContext(CurrencyContext)
}
