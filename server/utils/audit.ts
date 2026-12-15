// Audit log of MCP tool calls in mcp-audit.jsonl: appending, reading, clearing and the retention setting
import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  AUDIT_PRUNE_EVERY,
  type AuditEntry,
  auditRetentions,
  auditSql,
  DEFAULT_AUDIT_RETENTION,
  defaultDataDir,
  parseAuditLog,
  pruneAudit,
  serializer,
  writeAtomic,
} from '#core'

// Tool calls of MCP clients, appended to a JSON Lines file (one entry per line, so a crash cuts at most the last one).
// The retention lives next to it.
const file = () => join(defaultDataDir(), 'mcp-audit.jsonl')
const settingsFile = () => join(defaultDataDir(), 'mcp-audit-settings.json')

// Reads and writes run one after another: several tool calls may finish at the same time.
const serialized = serializer()

async function readText(path: string): Promise<string> {
  try {
    return await readFile(path, 'utf8')
  } catch (e) {
    if ((e as { code?: string }).code === 'ENOENT') return ''
    throw e
  }
}

async function retention(): Promise<number> {
  try {
    const days = JSON.parse((await readText(settingsFile())) || '{}').retentionDays
    return (auditRetentions as readonly number[]).includes(days) ? days : DEFAULT_AUDIT_RETENTION
  } catch {
    return DEFAULT_AUDIT_RETENTION
  }
}

const rewrite = (entries: AuditEntry[]) => writeAtomic(file(), entries.map((e) => `${JSON.stringify(e)}\n`).join(''))

// Old entries are also dropped on the first write of a process and every AUDIT_PRUNE_EVERY writes after it, so a log
// nobody opens does not grow without bound, also while the server runs for long.
let appends = 0

/**
 * Never throws, nor rejects (the promise is done once the entry is written): a log that cannot be written must not
 * break the tool call.
 */
export function recordAudit(entry: Omit<AuditEntry, 'id'>): Promise<void> {
  return serialized(async () => {
    if (appends++ % AUDIT_PRUNE_EVERY === 0) {
      await rewrite(pruneAudit(parseAuditLog(await readText(file())), await retention()))
    }
    await mkdir(defaultDataDir(), { recursive: true })
    await appendFile(
      file(),
      `${JSON.stringify({ id: crypto.randomUUID(), ...entry, sql: entry.sql && auditSql(entry.sql) })}\n`,
      { mode: 0o600 },
    )
  }).catch((e) => console.warn(`MCP audit log not written: ${(e as Error).message}`))
}

/** The entries within the retention period, newest first. */
export const getAudit = () =>
  serialized(async () => {
    const retentionDays = await retention()
    const all = parseAuditLog(await readText(file()))
    const kept = pruneAudit(all, retentionDays)
    if (kept.length !== all.length) await rewrite(kept)
    return { retentionDays, entries: kept.reverse() }
  })

export const clearAudit = () => serialized(() => rewrite([]))

export const setAuditRetention = (days: number) =>
  serialized(async () => {
    await writeAtomic(settingsFile(), JSON.stringify({ retentionDays: days }))
    await rewrite(pruneAudit(parseAuditLog(await readText(file())), days))
  })
