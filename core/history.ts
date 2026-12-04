// Query history entries: newest first, a repeated query replaces its previous entry, at most the limit of the settings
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

/** Newest first. Running the newest query again replaces it instead of adding a duplicate. */
export function addToHistory(history: HistoryEntry[], entry: HistoryEntry, limit = HISTORY_LIMIT): HistoryEntry[] {
  const repeat = history[0]?.connectionId === entry.connectionId && history[0].sql === entry.sql
  return [entry, ...(repeat ? history.slice(1) : history)].slice(0, limit)
}
