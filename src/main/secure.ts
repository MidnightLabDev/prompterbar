// Encrypting secrets (API keys, private calendar links) with the system keychain (safeStorage).
// If the system has no keychain, they are only scrambled, which is noted in the README.
import { safeStorage } from 'electron'

export function encrypt(text: string): string {
  if (safeStorage.isEncryptionAvailable()) return 'enc:' + safeStorage.encryptString(text).toString('base64')
  return 'raw:' + Buffer.from(text).toString('base64')
}

export function decrypt(v?: string): string {
  if (!v) return ''
  try {
    if (v.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(v.slice(4), 'base64'))
    if (v.startsWith('raw:')) return Buffer.from(v.slice(4), 'base64').toString()
  } catch {
    /* can't be read on this account */
  }
  return ''
}
