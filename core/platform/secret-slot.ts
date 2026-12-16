// A secret of the data directory kept in the OS keychain, otherwise in a file (mode 0600) next to the data
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { type Keychain, KeychainUnavailable } from './keychain.ts'

// Used by core/mcp/token.ts, which the launcher loads: no imports beyond keychain.ts and what it imports.

async function readSecretFile(file: string): Promise<string | undefined> {
  try {
    return (await readFile(file, 'utf8')).trim() || undefined
  } catch (e) {
    if ((e as { code?: string }).code === 'ENOENT') return undefined
    throw e
  }
}

/**
 * The secret from `keychain` (null: none), otherwise from `file`. With `create`, a new secret is stored when none
 * exists yet, and a secret found in the file is moved into a working keychain; the keychain must give it back
 * before the file is removed.
 */
export async function secretSlot(
  keychain: Keychain | null,
  file: string,
  create?: () => string,
): Promise<string | undefined> {
  if (keychain) {
    try {
      const stored = await keychain.get()
      if (stored) return stored
      if (!create) return await readSecretFile(file)
      const secret = (await readSecretFile(file)) ?? create()
      await keychain.set(secret)
      if ((await keychain.get()) !== secret) throw new Error('Keychain: the stored secret could not be read back')
      await rm(file, { force: true })
      return secret
    } catch (e) {
      if (!(e instanceof KeychainUnavailable)) throw e
      console.warn(`OS keychain not available (${e.message}), using ${file}`)
    }
  }
  const existing = await readSecretFile(file)
  if (existing || !create) return existing
  const secret = create()
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, secret, { mode: 0o600, flag: 'wx' })
  await chmod(file, 0o600)
  return secret
}
