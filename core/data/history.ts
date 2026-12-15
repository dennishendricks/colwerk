// Query history entries: newest first, repeats replaced, at most the limit of the settings, long SQL and errors cut
import { AUDIT_SQL_LIMIT, auditSql } from '../mcp/audit.ts'

export interface HistoryEntry {
  id: string
  connectionId: string
  sql: string
  /** ISO 8601 */
  executedAt: string
  durationMs?: number
  /** Rows of the last result set (the one the editor shows first). */
  rowCount?: number
  affectedRows?: number
  error?: string
}

// Keeps the stored file small; older queries are dropped. The settings can change it within HISTORY_LIMITS.
export const HISTORY_LIMIT = 50
export const HISTORY_LIMITS = { min: 10, max: 1000 } as const

/**
 * Newest first. Running the newest query again replaces it instead of adding a duplicate. SQL and error longer than
 * AUDIT_SQL_LIMIT are cut off like in the MCP audit log, so the file stays small.
 */
export function addToHistory(history: HistoryEntry[], entry: HistoryEntry, limit = HISTORY_LIMIT): HistoryEntry[] {
  entry = { ...entry, sql: auditSql(entry.sql) }
  if (entry.error && entry.error.length > AUDIT_SQL_LIMIT) {
    entry.error = `${entry.error.slice(0, AUDIT_SQL_LIMIT)}… [cut, ${entry.error.length} characters in all]`
  }
  const repeat = history[0]?.connectionId === entry.connectionId && history[0].sql === entry.sql
  return [entry, ...(repeat ? history.slice(1) : history)].slice(0, limit)
}
