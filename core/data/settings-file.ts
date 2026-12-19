// Settings file to move Colwerk to another machine: connections (secrets only with a passphrase), settings, query history and snippets
import { scrypt } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { connectionBody } from '../connections/connection-body.ts'
import { sameConnection } from '../connections/import/index.ts'
import type { ConnectionInput, ConnectionSummary } from '../connections/store.ts'
import { AppError, type ConnectionConfig } from '../types/index.ts'
import type { HistoryEntry } from './history.ts'
import { parseSettings, type Settings } from './settings.ts'
import { parseSnippets, type Snippet } from './snippets.ts'

export const SETTINGS_FILE_FORMAT = 'colwerk-settings'
export const SETTINGS_FILE_VERSION = 1
export const settingsParts = ['connections', 'settings', 'history', 'snippets'] as const
export type SettingsPart = (typeof settingsParts)[number]

const secretFields = ['password', 'sshSecret', 'mcpPassword'] as const
type Secrets = Pick<ConnectionConfig, (typeof secretFields)[number]>
/** A connection in the file: all of its settings, trust settings included, but no secret. */
export type FileConnection = Omit<ConnectionConfig, (typeof secretFields)[number]>

interface SealedSecrets {
  kdf: { name: 'scrypt'; N: number; r: number; p: number; salt: string }
  iv: string
  /** AES-256-GCM of the JSON `{ [connection id]: Secrets }`. */
  data: string
}

export interface SettingsFile {
  format: typeof SETTINGS_FILE_FORMAT
  version: number
  exportedAt: string
  connections?: FileConnection[]
  settings?: Settings
  history?: HistoryEntry[]
  snippets?: Snippet[]
  /** Only with a passphrase. */
  secrets?: SealedSecrets
}

/** What an export writes; connections may hold their secrets, they are sealed only with a passphrase. */
export interface SettingsContent {
  connections?: ConnectionConfig[]
  settings?: Settings
  history?: HistoryEntry[]
  snippets?: Snippet[]
}

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')
const unb64 = (s: string) => new Uint8Array(Buffer.from(s, 'base64'))

// scrypt with the parameters OWASP recommends (128 MiB of memory); the file keeps them, so they can change later.
const KDF = { N: 2 ** 17, r: 8, p: 1 }

function deriveKey(passphrase: string, salt: Uint8Array, { N, r, p }: typeof KDF): Promise<CryptoKey> {
  return new Promise((resolve, reject) =>
    scrypt(passphrase.normalize('NFC'), salt, 32, { N, r, p, maxmem: 256 * N * r }, (e, key) =>
      e
        ? reject(e)
        : resolve(crypto.subtle.importKey('raw', new Uint8Array(key), 'AES-GCM', false, ['encrypt', 'decrypt'])),
    ),
  )
}

async function seal(secrets: Record<string, Secrets>, passphrase: string): Promise<SealedSecrets> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const plain = new TextEncoder().encode(JSON.stringify(secrets))
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await deriveKey(passphrase, salt, KDF), plain)
  return { kdf: { name: 'scrypt', ...KDF, salt: b64(salt) }, iv: b64(iv), data: b64(new Uint8Array(data)) }
}

async function unseal(sealed: SealedSecrets, passphrase: string): Promise<Record<string, Secrets>> {
  const { name, N, r, p, salt } = sealed.kdf ?? {}
  if (name !== 'scrypt' || ![N, r, p].every(Number.isInteger) || N > 2 ** 20) {
    throw new AppError('settingsFileUnreadable', 'Unsupported encryption of the secrets')
  }
  try {
    const key = await deriveKey(passphrase, unb64(salt), { N, r, p })
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(sealed.iv) }, key, unb64(sealed.data))
    return JSON.parse(new TextDecoder().decode(plain))
  } catch {
    throw new AppError('passphraseWrong', 'Wrong passphrase')
  }
}

/** The file of `content`: secrets are left out without a passphrase, otherwise sealed with a key derived from it. */
export async function writeSettingsFile(content: SettingsContent, passphrase?: string): Promise<SettingsFile> {
  const secrets: Record<string, Secrets> = {}
  const connections = content.connections?.map((c) => {
    const { password, sshSecret, mcpPassword, ...config } = c
    if (password || sshSecret || mcpPassword) secrets[c.id] = { password, sshSecret, mcpPassword }
    return config
  })
  return {
    format: SETTINGS_FILE_FORMAT,
    version: SETTINGS_FILE_VERSION,
    exportedAt: new Date().toISOString(),
    connections,
    settings: content.settings,
    history: content.history,
    snippets: content.snippets,
    secrets: passphrase && Object.keys(secrets).length ? await seal(secrets, passphrase) : undefined,
  }
}

const isHistoryEntry = (e: unknown): e is HistoryEntry => {
  const v = e as Partial<HistoryEntry> | null
  return (
    !!v &&
    typeof v.id === 'string' &&
    typeof v.connectionId === 'string' &&
    typeof v.sql === 'string' &&
    typeof v.executedAt === 'string'
  )
}
const isConnection = (c: unknown): c is FileConnection =>
  !!c && typeof (c as FileConnection).id === 'string' && typeof (c as FileConnection).dialect === 'string'

/** Checks a settings file and keeps the valid entries of each part; the secrets stay sealed. */
export function parseSettingsFile(data: unknown): SettingsFile {
  const file = data as Partial<SettingsFile> | null
  if (file?.format !== SETTINGS_FILE_FORMAT) {
    throw new AppError('settingsFileUnreadable', 'Not a Colwerk settings file')
  }
  if (typeof file.version !== 'number' || file.version > SETTINGS_FILE_VERSION) {
    throw new AppError('settingsFileVersion', `Unsupported version ${String(file.version)}`)
  }
  const list = (v: unknown) => (Array.isArray(v) ? v : undefined)
  // Secrets of the file stay out of the connections: they only come from the sealed part.
  const strip = ({ password, sshSecret, mcpPassword, ...c }: FileConnection & Secrets): FileConnection => c
  return {
    format: SETTINGS_FILE_FORMAT,
    version: file.version,
    exportedAt: String(file.exportedAt ?? ''),
    connections: list(file.connections)?.filter(isConnection).map(strip),
    settings: file.settings === undefined ? undefined : parseSettings(file.settings),
    history: list(file.history)?.filter(isHistoryEntry),
    snippets: file.snippets === undefined ? undefined : parseSnippets(file.snippets),
    secrets: file.secrets,
  }
}

/** Reads and checks the settings file at `path` (see parseSettingsFile). */
export async function readSettingsFile(path: string): Promise<SettingsFile> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (e) {
    if ((e as { code?: string }).code !== 'ENOENT') throw e
    throw new AppError('importNotFound', `File not found: ${path}`, { params: { path } })
  }
  try {
    return parseSettingsFile(JSON.parse(text))
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e
    throw new AppError('settingsFileUnreadable', 'Not a Colwerk settings file')
  }
}

export type ConnectionStatus = 'new' | 'existing' | 'conflict'

export interface SettingsFilePreview {
  path: string
  exportedAt: string
  parts: SettingsPart[]
  /** The file holds secrets: importing them needs the passphrase. */
  hasSecrets: boolean
  connections: {
    connection: FileConnection
    /** `existing`: a local connection with the same settings; `conflict`: one with other settings. */
    status: ConnectionStatus
    /** Name of the local connection it matches. */
    local?: string
  }[]
  history: number
  snippets: { name: string; existing: boolean }[]
}

type Local = Omit<ConnectionSummary, 'hasPassword' | 'hasSshSecret' | 'hasMcpPassword' | 'disconnected'>

/** The local connection a connection of the file stands for: the one with its id, else the same server and login. */
const match = (c: FileConnection, existing: ConnectionSummary[]) =>
  existing.find((l) => l.id === c.id) ?? existing.find((l) => sameConnection(c, l))

const settingsOf = (c: Local | FileConnection) => {
  const { id, hasPassword, hasSshSecret, hasMcpPassword, disconnected, ...rest } = c as ConnectionSummary
  return JSON.stringify(
    Object.entries(rest)
      .filter(([, v]) => v !== undefined && v !== '')
      .sort(([a], [b]) => a.localeCompare(b)),
  )
}

/** What the import of `file` would do with the connections and snippets there are now. */
export function previewSettingsFile(
  file: SettingsFile,
  path: string,
  existing: ConnectionSummary[],
  snippets: Snippet[],
): SettingsFilePreview {
  return {
    path,
    exportedAt: file.exportedAt,
    parts: settingsParts.filter((p) => file[p] !== undefined),
    hasSecrets: !!file.secrets,
    connections: (file.connections ?? []).map((connection) => {
      const local = match(connection, existing)
      const status = !local ? 'new' : settingsOf(local) === settingsOf(connection) ? 'existing' : 'conflict'
      return { connection, status, local: local?.name }
    }),
    history: file.history?.length ?? 0,
    snippets: (file.snippets ?? []).map((s) => ({
      name: s.name,
      existing: snippets.some((o) => o.id === s.id || (o.name === s.name && o.dialect === s.dialect)),
    })),
  }
}

export interface SettingsImport {
  /** Connections to save: new ones keep the id of the file, replaced ones take the id of the local one. */
  save: { input: ConnectionInput; replaces: boolean }[]
  failed: { name: string; message: string }[]
  /** History entries to merge, their connections those of this machine. */
  history: HistoryEntry[]
}

/**
 * Plans the import of the connections `replace` (ids of the file) and of the new ones in `add`; matching connections
 * not in `replace` stay as they are. The secrets of the file are used if `passphrase` is given.
 */
export async function planSettingsImport(
  file: SettingsFile,
  existing: ConnectionSummary[],
  choice: { add: string[]; replace: string[] },
  passphrase?: string,
): Promise<SettingsImport> {
  const secrets = file.secrets && passphrase ? await unseal(file.secrets, passphrase) : {}
  const result: SettingsImport = { save: [], failed: [], history: [] }
  // Connection id of the file → id on this machine, for the history.
  const ids = new Map(existing.map((c) => [c.id, c.id]))
  for (const c of file.connections ?? []) {
    const local = match(c, existing)
    if (local) ids.set(c.id, local.id)
    if (!(local ? choice.replace : choice.add).includes(c.id)) continue
    const sealed = Object.fromEntries(
      secretFields.map((f) => [f, secrets[c.id]?.[f]]).filter(([, v]) => typeof v === 'string'),
    )
    const parsed = connectionBody.safeParse({ ...c, ...sealed, id: local?.id ?? c.id })
    if (!parsed.success) {
      result.failed.push({ name: c.name, message: parsed.error.issues[0]?.message ?? 'Invalid connection' })
      continue
    }
    if (!local) ids.set(c.id, c.id)
    result.save.push({ input: { ...parsed.data, variables: c.variables }, replaces: !!local })
  }
  result.history = (file.history ?? []).flatMap((e) => {
    const id = ids.get(e.connectionId)
    return id ? [{ ...e, connectionId: id }] : []
  })
  return result
}

/** Both histories in one, newest first, each entry once, at most `limit` entries. */
export function mergeHistory(local: HistoryEntry[], imported: HistoryEntry[], limit: number): HistoryEntry[] {
  const seen = new Set(local.map((e) => e.id))
  const all = [...local, ...imported.filter((e) => !seen.has(e.id))]
  return all.sort((a, b) => b.executedAt.localeCompare(a.executedAt)).slice(0, limit)
}
