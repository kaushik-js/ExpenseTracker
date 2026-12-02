import React, { useState } from 'react'
import { api } from '../api/client'
import { useCurrency } from '../context/CurrencyContext'

function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${kb.toFixed(1)} KB`
  return `${(kb / 1024).toFixed(2)} MB`
}

export default function BackupRestorePage() {
  const { storageStats, refreshStorageStats } = useCurrency()
  const [selectedFile, setSelectedFile] = useState(null)
  const [isDownloading, setIsDownloading] = useState(false)
  const [isRestoring, setIsRestoring] = useState(false)
  const [message, setMessage] = useState(null)
  const [error, setError] = useState(null)

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      setSelectedFile(e.target.files[0])
      setMessage(null)
      setError(null)
    }
  }

  const handleDownloadBackup = async () => {
    setIsDownloading(true)
    setMessage(null)
    setError(null)
    try {
      const { filename } = await api.downloadBackup()
      setMessage(`Exported local SQLite backup (${filename}).`)
    } catch (err) {
      setError(err.message)
    } finally {
      setIsDownloading(false)
    }
  }

  const handleRestore = async (e) => {
    e.preventDefault()
    if (!selectedFile) {
      alert('Please choose a .db backup file first.')
      return
    }

    if (
      !confirm(
        'WARNING: Restoring from a backup will overwrite your local database on this device. Make sure you have downloaded a backup first. Do you want to proceed?'
      )
    ) {
      return
    }

    setIsRestoring(true)
    setMessage(null)
    setError(null)

    try {
      const res = await api.restoreBackup(selectedFile)
      await refreshStorageStats()
      setMessage(res.message || 'Local database restored successfully! Reloading data...')
      setSelectedFile(null)
      const fileInput = document.getElementById('backup-file-input')
      if (fileInput) fileInput.value = ''
      setTimeout(() => {
        window.location.reload()
      }, 1000)
    } catch (err) {
      setError(err.message)
    } finally {
      setIsRestoring(false)
    }
  }

  return (
    <div>
      <h1 style={{ marginBottom: '0.5rem' }}>Data Backup &amp; Restore</h1>
      <p style={{ color: 'var(--text-muted)', marginBottom: '1.25rem', fontSize: '0.92rem' }}>
        Your SQLite <code>.db</code> is stored privately inside this browser&apos;s local storage ({formatBytes(storageStats?.byteSize)}). Each browser &amp; device has its own isolated local database—export a <code>.db</code> backup anytime to move or keep a copy.
      </p>

      <div className="grid grid-2">
        {/* Backup Card */}
        <div className="card">
          <h2 style={{ fontSize: '1.25rem', marginBottom: '0.5rem' }}>Download SQLite Backup</h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: '1.25rem' }}>
            Exports your browser&apos;s local SQLite <code>.db</code> file containing all your transactions, split
            ledgers, categories, and bank profiles.
          </p>
          <button
            type="button"
            className="btn"
            disabled={isDownloading}
            onClick={handleDownloadBackup}
          >
            {isDownloading ? 'Exporting...' : '💾 Download Backup (.db)'}
          </button>
        </div>

        {/* Restore Card */}
        <div className="card">
          <h2 style={{ fontSize: '1.25rem', marginBottom: '0.5rem' }}>Restore From Backup</h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: '1.25rem' }}>
            Upload a valid <code>.db</code>, <code>.sqlite</code>, or <code>.sqlite3</code> backup file to replace the
            local database stored on this browser.
          </p>

          <form onSubmit={handleRestore}>
            <div style={{ marginBottom: '1rem' }}>
              <input
                id="backup-file-input"
                type="file"
                accept=".db,.sqlite,.sqlite3"
                className="input"
                onChange={handleFileChange}
              />
            </div>

            <button
              type="submit"
              className="btn btn-danger"
              disabled={!selectedFile || isRestoring}
            >
              {isRestoring ? 'Restoring...' : 'Upload & Restore Database'}
            </button>
          </form>

          {message && (
            <div
              style={{
                marginTop: '1rem',
                padding: '0.75rem',
                borderRadius: '6px',
                background: '#d1fae5',
                color: '#065f46',
                fontWeight: 500,
              }}
            >
              {message}
            </div>
          )}

          {error && (
            <div
              style={{
                marginTop: '1rem',
                padding: '0.75rem',
                borderRadius: '6px',
                background: '#fee2e2',
                color: '#991b1b',
                fontWeight: 500,
              }}
            >
              {error}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
