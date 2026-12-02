const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function getWebCrypto() {
  if (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.subtle) {
    return globalThis.crypto
  }
  throw new Error('WebCrypto API is unavailable in this environment.')
}

export function normalizeLinkCode(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
}

export function generateLinkCode() {
  const c = getWebCrypto()
  const rand = new Uint8Array(12)
  c.getRandomValues(rand)
  const chars = Array.from(rand, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('')
  return `EXP-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`
}

function toHex(buffer) {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

export function bytesToBase64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  const chunkSize = 0x8000
  let binary = ''
  for (let i = 0; i < arr.length; i += chunkSize) {
    const chunk = arr.subarray(i, Math.min(i + chunkSize, arr.length))
    binary += String.fromCharCode(...chunk)
  }
  return btoa(binary)
}

export function base64ToBytes(b64) {
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

export async function deriveSyncCredentials(rawLinkCode) {
  const normalized = normalizeLinkCode(rawLinkCode)
  if (normalized.length < 8) {
    throw new Error('Link Code must be at least 8 characters long.')
  }

  const c = getWebCrypto()
  const enc = new TextEncoder()

  const channelDigest = await c.subtle.digest('SHA-256', enc.encode(`expense-tracker-channel-v1:${normalized}`))
  const ownerDigest = await c.subtle.digest('SHA-256', enc.encode(`expense-tracker-owner-v1:${normalized}`))
  const saltDigest = await c.subtle.digest('SHA-256', enc.encode(`expense-tracker-salt-v1:${normalized}`))

  const keyMaterial = await c.subtle.importKey('raw', enc.encode(normalized), 'PBKDF2', false, ['deriveKey'])
  const aesKey = await c.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: new Uint8Array(saltDigest),
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )

  return {
    normalizedCode: normalized,
    channelId: toHex(channelDigest),
    ownerTokenHash: toHex(ownerDigest),
    aesKey,
  }
}

export async function encryptBytes(aesKey, bytes) {
  const c = getWebCrypto()
  const iv = new Uint8Array(12)
  c.getRandomValues(iv)
  const cipherBuffer = await c.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  )
  return {
    ciphertext_b64: bytesToBase64(new Uint8Array(cipherBuffer)),
    iv_b64: bytesToBase64(iv),
  }
}

export async function decryptBytes(aesKey, ciphertextB64, ivB64) {
  const c = getWebCrypto()
  const cipherBytes = base64ToBytes(ciphertextB64)
  const iv = base64ToBytes(ivB64)
  try {
    const plainBuffer = await c.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, cipherBytes)
    return new Uint8Array(plainBuffer)
  } catch {
    throw new Error('Failed to decrypt synced database. Please verify your Link Code is exact.')
  }
}
