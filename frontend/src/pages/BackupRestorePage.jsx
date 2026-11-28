import React, { useState } from 'react'
import { api } from '../api/client'

export default function BackupRestorePage() {
  const [selectedFile, setSelectedFile] = useState(null)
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

  const handleRestore = async (e) => {
    e.preventDefault()
    if (!selectedFile) {
      alert('Please choose a .db backup file first.')
      return
    }

    if (
      !confirm(
        'WARNING: Restoring from a backup will overwrite the current database. Make sure you have downloaded a backup first. Do you want to proceed?'
      )
    ) {
      return
    }

    setIsRestoring(true)
    setMessage(null)
    setError(null)

    try {
      const res = await api.restoreBackup(selectedFile)
      setMessage(res.message || 'Database restored successfully! Reloading data...')
      setSelectedFile(null)
      // Reset file input
      document.getElementById('backup-file-input').value = ''
      setTimeout(() => {
        window.location.reload()
      }, 1500)
    } catch (err) {
      setError(err.message)
    } finally {
      setIsRestoring(false)
    }
  }

  return (
    <div>
      <h1 style={{ marginBottom: '1.25rem' }}>Data Backup &amp; Restore</h1>

      <div className="grid grid-2">
        {/* Backup Card */}
        <div className="card">
          <h2 style={{ fontSize: '1.25rem', marginBottom: '0.5rem' }}>Download SQLite Backup</h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: '1.25rem' }}>
            Generates a live, consistent SQLite snapshot containing all your transactions, split ledgers, categories,
            and bank profiles.
          </p>
          <a
            href={api.downloadBackupUrl}
            className="btn"
            style={{ textDecoration: 'none', display: 'inline-block' }}
            download
          >
            &#128190; Download Backup (.db)
          </a>
        </div>

        {/* Restore Card */}
        <div className="card">
          <h2 style={{ fontSize: '1.25rem', marginBottom: '0.5rem' }}>Restore From Backup</h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: '1.25rem' }}>
            Upload a valid <code>.db</code>, <code>.sqlite</code>, or <code>.sqlite3</code> backup file to replace the
            current database state.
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
