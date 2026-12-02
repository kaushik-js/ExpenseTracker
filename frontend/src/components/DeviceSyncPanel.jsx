import React, { useState } from 'react'
import { useCurrency } from '../context/CurrencyContext'
import { syncManager } from '../db/syncManager'

function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${kb.toFixed(1)} KB`
  return `${(kb / 1024).toFixed(2)} MB`
}

export default function DeviceSyncPanel({ compact = false }) {
  const { syncState, storageStats, refreshStorageStats } = useCurrency()
  const [joinCode, setJoinCode] = useState('')
  const [customNewCode, setCustomNewCode] = useState('')
  const [showCode, setShowCode] = useState(false)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState(null)

  const handleGenerateAndEnable = async () => {
    setBusy(true)
    setFeedback(null)
    try {
      const next = await syncManager.createNewSyncChannel(customNewCode.trim() || null)
      setCustomNewCode('')
      setShowCode(true)
      await refreshStorageStats()
      setFeedback({
        type: 'success',
        text: `Sync enabled! Save Link Code "${next.linkCode}" and enter it on another device to sync.`,
      })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  const handleJoinCode = async (e) => {
    e.preventDefault()
    if (!joinCode.trim()) return
    if (
      !confirm(
        'Linking to an existing Sync Code will replace the local database on THIS browser with the encrypted database stored under that Link Code. Continue?'
      )
    ) {
      return
    }
    setBusy(true)
    setFeedback(null)
    try {
      await syncManager.joinExistingSyncChannel(joinCode)
      setJoinCode('')
      await refreshStorageStats()
      setFeedback({
        type: 'success',
        text: 'Linked and loaded your encrypted database onto this device!',
      })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  const handleSyncNow = async () => {
    setBusy(true)
    setFeedback(null)
    try {
      await syncManager.syncIfRemoteNewer()
      if (syncManager.getState().dirty) {
        await syncManager.pushCloudSnapshot({ force: false })
      }
      await refreshStorageStats()
      setFeedback({ type: 'success', text: 'Device is up to date with encrypted cloud copy.' })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  const handlePullCloud = async () => {
    setBusy(true)
    setFeedback(null)
    try {
      await syncManager.pullCloudSnapshot()
      await refreshStorageStats()
      setFeedback({ type: 'success', text: 'Pulled latest encrypted cloud copy into this browser.' })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  const handleForcePushLocal = async () => {
    setBusy(true)
    setFeedback(null)
    try {
      await syncManager.pushCloudSnapshot({ force: true })
      await refreshStorageStats()
      setFeedback({ type: 'success', text: 'Pushed this device database to cloud sync.' })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  const handleUnlink = async (deleteRemote) => {
    const msg = deleteRemote
      ? 'Unlink this device AND permanently delete the encrypted cloud copy? Your local database on this browser will stay intact.'
      : 'Unlink this device from multi-device sync? Your local database on this browser will remain intact.'
    if (!confirm(msg)) return

    setBusy(true)
    setFeedback(null)
    try {
      await syncManager.unlinkDevice({ deleteRemote })
      await refreshStorageStats()
      setFeedback({
        type: 'success',
        text: deleteRemote ? 'Unlinked and deleted encrypted cloud copy.' : 'Device unlinked. Switched to Local Only mode.',
      })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  const handleCopyCode = async () => {
    if (!syncState.linkCode) return
    try {
      await navigator.clipboard.writeText(syncState.linkCode)
      setFeedback({ type: 'success', text: 'Link Code copied to clipboard.' })
    } catch {
      setFeedback({ type: 'error', text: 'Could not copy automatically — copy it from the box above.' })
    }
  }

  return (
    <div className="card" style={{ marginTop: compact ? 0 : '1.5rem' }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '0.75rem',
          marginBottom: '0.75rem',
        }}
      >
        <div>
          <h2 style={{ fontSize: '1.15rem', marginBottom: '0.2rem' }}>
            Local Device Storage &amp; Optional Link Sync
          </h2>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>
            Your SQLite <code>.db</code> is stored privately inside this browser&apos;s local IndexedDB ({formatBytes(storageStats?.byteSize)}). Other browsers &amp; devices are completely isolated unless you connect them with a Link Code.
          </p>
        </div>
        <span
          className={`badge ${syncState.linked ? 'badge-success' : 'badge-neutral'}`}
          style={{ fontSize: '0.8rem', padding: '0.3rem 0.65rem' }}
        >
          {syncState.linked ? `☁️ Linked (v${syncState.version})` : '🔒 Local Device Only'}
        </span>
      </div>

      {!syncState.linked ? (
        <div className="grid grid-2" style={{ marginTop: '1rem' }}>
          <div style={{ padding: '1rem', border: '1px solid var(--border)', borderRadius: 'var(--radius)' }}>
            <h3 style={{ fontSize: '0.98rem', marginBottom: '0.4rem' }}>Share This Device via Link Code</h3>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: '0.75rem' }}>
              Generates a secret Link Code and end-to-end encrypts your <code>.db</code> in the browser before syncing (no login required).
            </p>
            <input
              type="text"
              className="input"
              placeholder="Optional custom passphrase (min 8 chars) or leave blank"
              value={customNewCode}
              onChange={(e) => setCustomNewCode(e.target.value)}
              style={{ marginBottom: '0.65rem' }}
            />
            <button type="button" className="btn" disabled={busy} onClick={handleGenerateAndEnable}>
              {busy ? 'Encrypting...' : 'Generate Link Code & Enable Sync'}
            </button>
          </div>

          <div style={{ padding: '1rem', border: '1px solid var(--border)', borderRadius: 'var(--radius)' }}>
            <h3 style={{ fontSize: '0.98rem', marginBottom: '0.4rem' }}>Join Another Device&apos;s Workspace</h3>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: '0.75rem' }}>
              Already created a Link Code on your laptop or phone? Paste it here to download &amp; sync that encrypted <code>.db</code> locally.
            </p>
            <form onSubmit={handleJoinCode}>
              <input
                type="text"
                className="input"
                placeholder="EXP-XXXX-XXXX-XXXX"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
                required
                style={{ marginBottom: '0.65rem' }}
              />
              <button type="submit" className="btn btn-secondary" disabled={busy || !joinCode.trim()}>
                {busy ? 'Linking...' : 'Link This Device'}
              </button>
            </form>
          </div>
        </div>
      ) : (
        <div style={{ marginTop: '1rem', padding: '1rem', background: '#f8fafc', borderRadius: 'var(--radius)', border: '1px solid var(--border)' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem', alignItems: 'center', marginBottom: '0.85rem' }}>
            <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>Link Code:</span>
            <code
              style={{
                padding: '0.3rem 0.65rem',
                background: '#fff',
                border: '1px solid var(--border)',
                borderRadius: '6px',
                fontWeight: 700,
                letterSpacing: '0.04em',
              }}
            >
              {showCode ? syncState.linkCode : 'EXP-••••-••••-••••'}
            </code>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowCode((s) => !s)}>
              {showCode ? 'Hide' : 'Show'}
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleCopyCode}>
              Copy
            </button>
            {syncState.lastSyncedAt && (
              <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                Last synced: {new Date(syncState.lastSyncedAt).toLocaleString()}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            <button type="button" className="btn btn-sm" disabled={busy} onClick={handleSyncNow}>
              {busy ? 'Syncing...' : '↻ Sync Now'}
            </button>
            {syncState.status === 'conflict' && (
              <>
                <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={handlePullCloud}>
                  Pull Cloud Copy
                </button>
                <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={handleForcePushLocal}>
                  Overwrite Cloud with Local
                </button>
              </>
            )}
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => handleUnlink(false)}>
              Unlink Device
            </button>
            <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => handleUnlink(true)}>
              Unlink &amp; Delete Cloud Copy
            </button>
          </div>
        </div>
      )}

      {(syncState.error || feedback) && (
        <div
          style={{
            marginTop: '0.85rem',
            padding: '0.7rem',
            borderRadius: '6px',
            background:
              syncState.status === 'conflict' || feedback?.type === 'error' || syncState.error
                ? '#fee2e2'
                : '#d1fae5',
            color:
              syncState.status === 'conflict' || feedback?.type === 'error' || syncState.error
                ? '#991b1b'
                : '#065f46',
            fontSize: '0.88rem',
            fontWeight: 500,
          }}
        >
          {feedback?.text || syncState.error}
        </div>
      )}
    </div>
  )
}
