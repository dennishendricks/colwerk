// Connection store: the connection list in connections.json with passwords encrypted by a key from the OS keychain
import { hkdfSync } from 'node:crypto'
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { serializer, writeAtomic } from '../data/atomic-file.ts'
import { defaultDataDir } from '../data/dir.ts'
import { type Keychain, keychain, KeychainUnavailable } from '../platform/keychain.ts'
import type { ConnectionConfig } from '../types/index.ts'

/** Connection as returned to the UI: never contains the password. */
export type ConnectionSummary = Omit<ConnectionConfig, 'password' | 'sshSecret' | 'mcpPassword'> & {
  hasPassword: boolean
  hasSshSecret: boolean
  hasMcpPassword: boolean
  /** Disconnected by the user (set by the API from the workbench, not stored). */
  disconnected?: boolean
}

/**
 * `password: undefined` keeps the stored password, `''` removes it, any other string replaces it; the same for `sshSecret` and `mcpPassword`.
 */
export type ConnectionInput = ConnectionConfig

type StoredConnection = Omit<ConnectionConfig, 'password' | 'sshSecret' | 'mcpPassword'> & {
  passwordEnc?: string
  sshSecretEnc?: string
  mcpPasswordEnc?: string
}

/** A connection id the store does not know; the server answers 404 (h3 takes `statusCode` from a thrown error). */
export class UnknownConnection extends Error {
  readonly statusCode = 404
  constructor(id: string) {
    super(`Unknown connection: ${id}`)
  }
}

// Storage in `defaultDataDir()` (overridable with COLWERK_DATA_DIR):
//   connections.json  – connection list, passwords AES-256-GCM encrypted
// The 256-bit key lives in the OS keychain (see keychain.ts). Without a usable keychain, or with
// COLWERK_KEYCHAIN=off, it lives next to the data in `secret.key` (file mode 0600), which only protects
// against accidental disclosure (backups, sync folders, screen sharing). A `secret.key` of an older
// version is moved into the keychain on first use.
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

async function readKeyFile(file: string): Promise<string | undefined> {
  try {
    return (await readFile(file, 'utf8')).trim()
  } catch (e) {
    if ((e as { code?: string }).code === 'ENOENT') return undefined
    throw e
  }
}

// Fields that only label a connection in the UI: changing them keeps its sessions open.
const labels = new Set(['name', 'folder', 'color'])
const field = (c: ConnectionConfig, key: string) => {
  const value = (c as unknown as Record<string, unknown>)[key]
  return value === '' ? undefined : JSON.stringify(value)
}

/** Whether a connection connects differently after an edit, so that its open sessions have to be closed. */
export function connectsDifferently(before: ConnectionConfig, after: ConnectionConfig): boolean {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)])
  return [...keys].some((k) => !labels.has(k) && field(before, k) !== field(after, k))
}

export class ConnectionStore {
  private key?: Promise<CryptoKey>
  private secretKey?: Promise<string>
  private serialized = serializer()

  constructor(
    private dir = defaultDataDir(),
    private secrets: Keychain | null = process.env.COLWERK_KEYCHAIN === 'off' ? null : keychain(dir),
  ) {}

  async list(): Promise<ConnectionSummary[]> {
    return (await this.read()).map(({ passwordEnc, sshSecretEnc, mcpPasswordEnc, ...c }) => ({
      ...c,
      hasPassword: !!passwordEnc,
      hasSshSecret: !!sshSecretEnc,
      hasMcpPassword: !!mcpPasswordEnc,
    }))
  }

  async get(id: string): Promise<ConnectionConfig> {
    const stored = (await this.read()).find((c) => c.id === id)
    if (!stored) throw new UnknownConnection(id)
    const { passwordEnc, sshSecretEnc, mcpPasswordEnc, ...config } = stored
    return {
      ...config,
      password: passwordEnc ? await this.decrypt(passwordEnc) : undefined,
      sshSecret: sshSecretEnc ? await this.decrypt(sshSecretEnc) : undefined,
      mcpPassword: mcpPasswordEnc ? await this.decrypt(mcpPasswordEnc) : undefined,
    }
  }

  /** Resolves an input without password, SSH secret or MCP password against the stored ones (`undefined` = keep). */
  async resolve(input: ConnectionInput): Promise<ConnectionConfig> {
    if (input.password !== undefined && input.sshSecret !== undefined && input.mcpPassword !== undefined) return input
    const existing = (await this.read()).find((c) => c.id === input.id)
    return {
      ...input,
      password: input.password ?? (existing?.passwordEnc ? await this.decrypt(existing.passwordEnc) : undefined),
      sshSecret: input.sshSecret ?? (existing?.sshSecretEnc ? await this.decrypt(existing.sshSecretEnc) : undefined),
      mcpPassword:
        input.mcpPassword ?? (existing?.mcpPasswordEnc ? await this.decrypt(existing.mcpPasswordEnc) : undefined),
    }
  }

  /** Records the SSH host key of a connection (trust on first use). */
  setSshHostKey(id: string, fingerprint: string): Promise<void> {
    return this.mutate(async (all) =>
      all.map((c) => (c.id === id && !c.sshHostKey ? { ...c, sshHostKey: fingerprint } : c)),
    )
  }

  save(input: ConnectionInput): Promise<void> {
    return this.mutate(async (all) => {
      const { password, sshSecret, mcpPassword, ...config } = input
      const existing = all.find((c) => c.id === input.id)
      const seal = async (plain: string | undefined, kept: string | undefined) =>
        plain === undefined ? kept : plain === '' ? undefined : await this.encrypt(plain)
      const next: StoredConnection = {
        ...config,
        passwordEnc: await seal(password, existing?.passwordEnc),
        sshSecretEnc: await seal(sshSecret, existing?.sshSecretEnc),
        mcpPasswordEnc: await seal(mcpPassword, existing?.mcpPasswordEnc),
      }
      return existing ? all.map((c) => (c.id === input.id ? next : c)) : [...all, next]
    })
  }

  remove(id: string): Promise<void> {
    return this.mutate(async (all) => all.filter((c) => c.id !== id))
  }

  private async read(): Promise<StoredConnection[]> {
    const file = join(this.dir, 'connections.json')
    let text: string
    try {
      text = await readFile(file, 'utf8')
    } catch (e) {
      if ((e as { code?: string }).code === 'ENOENT') return []
      throw e
    }
    // Never replaced while damaged (every change reads it first): it holds the user's connections.
    try {
      const all: unknown = JSON.parse(text)
      if (Array.isArray(all)) return all
    } catch (e) {
      if (!(e instanceof SyntaxError)) throw e
    }
    throw new Error(`${file} is damaged and cannot be read. Repair or remove it, then restart Colwerk.`)
  }

  private mutate(fn: (all: StoredConnection[]) => Promise<StoredConnection[]>): Promise<void> {
    return this.serialized(async () => {
      const next = await fn(await this.read())
      await writeAtomic(join(this.dir, 'connections.json'), JSON.stringify(next, null, 2))
    })
  }

  /** HMAC key of the masking method `hash`, derived from the store's key: stable per data directory, never stored. */
  async maskKey(): Promise<Uint8Array> {
    return new Uint8Array(hkdfSync('sha256', unb64(await this.secret()), '', 'colwerk-mask', 32))
  }

  private cryptoKey(): Promise<CryptoKey> {
    if (!this.key) {
      this.key = (async () => {
        const raw = unb64(await this.secret())
        return crypto.subtle.importKey('raw', raw as Uint8Array<ArrayBuffer>, 'AES-GCM', false, ['encrypt', 'decrypt'])
      })()
      // E.g. keychain access denied: ask again on the next call.
      this.key.catch(() => (this.key = undefined))
    }
    return this.key
  }

  /** The key (base64), read or created once: concurrent first calls must not create two keys. */
  private secret(): Promise<string> {
    if (!this.secretKey) {
      this.secretKey = this.loadSecret()
      this.secretKey.catch(() => (this.secretKey = undefined))
    }
    return this.secretKey
  }

  /** The key (base64): from the keychain, otherwise from `secret.key`; created on first use. */
  private async loadSecret(): Promise<string> {
    const file = join(this.dir, 'secret.key')
    if (this.secrets) {
      try {
        const stored = await this.secrets.get()
        if (stored) return stored
        const secret = (await readKeyFile(file)) ?? b64(crypto.getRandomValues(new Uint8Array(32)))
        await this.secrets.set(secret)
        if ((await this.secrets.get()) !== secret) throw new Error('Keychain: the stored key could not be read back')
        await rm(file, { force: true })
        return secret
      } catch (e) {
        if (!(e instanceof KeychainUnavailable)) throw e
        console.warn(`OS keychain not available (${e.message}), using ${file}`)
      }
    }
    const existing = await readKeyFile(file)
    if (existing) return existing
    const secret = b64(crypto.getRandomValues(new Uint8Array(32)))
    await mkdir(this.dir, { recursive: true })
    await writeFile(file, secret, { mode: 0o600, flag: 'wx' })
    await chmod(file, 0o600)
    return secret
  }

  private async encrypt(plain: string): Promise<string> {
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const data = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      await this.cryptoKey(),
      new TextEncoder().encode(plain),
    )
    return `v1:${b64(iv)}:${b64(new Uint8Array(data))}`
  }

  private async decrypt(enc: string): Promise<string> {
    const [version, iv, data] = enc.split(':')
    if (version !== 'v1' || !iv || !data) throw new Error('Unsupported password encoding')
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await this.cryptoKey(), unb64(data))
    return new TextDecoder().decode(plain)
  }
}
