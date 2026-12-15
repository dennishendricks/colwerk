// Audit log of MCP tool calls: the entry format, parsing of the JSON Lines file and pruning by retention and count
/** One tool call of an MCP client. Never holds result rows. */
export interface AuditEntry {
  id: string
  /** ISO 8601, start of the call. */
  at: string
  /** Name and version the MCP client reported, `unknown` without. */
  client: string
  tool: string
  connectionId?: string
  /** Name at the time of the call; the connection may be renamed or deleted since. */
  connectionName?: string
  sql?: string
  durationMs: number
  /** Rows returned to the client (run-query, sample-rows). */
  rowCount?: number
  /** Columns masked in the answer (core/mcp/masking.ts). */
  masked?: string[]
  status: 'ok' | 'error' | 'timeout'
  error?: string
  /** Marker written by pruneAudit in place of the entries the count limit pushed out. */
  dropped?: number
}

/** Choices for how long entries are kept, in days. */
export const auditRetentions = [7, 30, 90, 365] as const
export const DEFAULT_AUDIT_RETENTION = 30
// Bounds the file also within the retention period.
export const AUDIT_LIMIT = 10_000
// The server prunes the log every so many writes (server/utils/audit.ts), so it holds at most about the sum of both.
export const AUDIT_PRUNE_EVERY = 1_000
// Longer SQL is cut off, so a flood of huge statements cannot fill the disk.
export const AUDIT_SQL_LIMIT = 10_000

/** `sql` cut to AUDIT_SQL_LIMIT characters, with a comment saying so. */
export const auditSql = (sql: string) =>
  sql.length > AUDIT_SQL_LIMIT ? `${sql.slice(0, AUDIT_SQL_LIMIT)}\n-- cut off, ${sql.length} characters in all` : sql

/** Entries of a JSON Lines log, oldest first; unreadable lines (e.g. cut off by a crash) are skipped. */
export function parseAuditLog(text: string): AuditEntry[] {
  const entries: AuditEntry[] = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      const entry = JSON.parse(line)
      if (typeof entry?.id === 'string' && typeof entry.at === 'string' && typeof entry.tool === 'string') {
        entries.push(entry)
      }
    } catch {
      // Skipped, see above.
    }
  }
  return entries
}

/**
 * The entries younger than `retentionDays`, at most AUDIT_LIMIT (the newest); order kept. Entries the limit pushes out
 * are replaced by one marker with their number, so a flood of calls stays visible.
 */
export function pruneAudit(entries: AuditEntry[], retentionDays: number, now = Date.now()): AuditEntry[] {
  const since = now - retentionDays * 86_400_000
  const recent = entries.filter((e) => Date.parse(e.at) >= since)
  if (recent.length <= AUDIT_LIMIT) return recent
  const out = recent.slice(0, -(AUDIT_LIMIT - 1))
  const marker: AuditEntry = {
    id: crypto.randomUUID(),
    at: out.at(-1)!.at,
    client: 'colwerk',
    tool: 'audit',
    durationMs: 0,
    status: 'ok',
    dropped: out.reduce((n, e) => n + (e.dropped ?? 1), 0),
  }
  return [marker, ...recent.slice(-(AUDIT_LIMIT - 1))]
}
