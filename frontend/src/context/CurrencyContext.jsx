import React, { createContext, useContext, useState, useEffect } from 'react'
import { api } from '../api/client'

const CurrencyContext = createContext({
  profile: null,
  currency: 'INR',
  currencySymbol: '₹',
  formatAmount: (amount) => `₹${parseFloat(amount || 0).toFixed(2)}`,
  updateProfile: async () => {},
  deleteAccount: async () => {},
  reloadProfile: async () => {},
  loading: true,
})

export function CurrencyProvider({ children }) {
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)

  const loadProfile = async () => {
    try {
      const data = await api.getProfile()
      setProfile(data)
    } catch (err) {
      console.error('Failed to load user profile:', err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadProfile()
  }, [])

  const updateProfile = async (updates) => {
    const updated = await api.updateProfile(updates)
    setProfile(updated)
    return updated
  }

  const deleteAccount = async () => {
    const res = await api.deleteProfile()
    await loadProfile()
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
