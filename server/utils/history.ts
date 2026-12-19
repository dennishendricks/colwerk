// Query history in history.json: reading, recording and clearing, one write at a time
import { join } from 'node:path'
import {
  addToHistory,
  defaultDataDir,
  type HistoryEntry,
  mergeHistory,
  readJsonFile,
  serializer,
  writeAtomic,
} from '#core'

// Executed tab queries, kept in a file like the workspace (see workspace.post.ts).

let history: HistoryEntry[] | undefined
// Reads and writes run one after another: several tabs may finish at the same time.
const serialized = serializer()

async function load(): Promise<HistoryEntry[]> {
  if (history) return history
  history =
    (await readJsonFile(join(defaultDataDir(), 'history.json'), (v): v is HistoryEntry[] => Array.isArray(v))) ?? []
  return history
}

async function save(entries: HistoryEntry[]) {
  await writeAtomic(join(defaultDataDir(), 'history.json'), JSON.stringify(entries))
  history = entries
}

export const getHistory = () => serialized(load)

export const clearHistory = () => serialized(() => save([]))

/** Merges imported entries into the history (see mergeHistory). */
export const importHistory = (entries: HistoryEntry[]) =>
  serialized(async () => save(mergeHistory(await load(), entries, (await getSettings()).history.limit)))

/** Never fails: a history that cannot be written must not break the query. */
export function recordHistory(entry: Omit<HistoryEntry, 'id'>): void {
  serialized(async () =>
    save(addToHistory(await load(), { id: crypto.randomUUID(), ...entry }, (await getSettings()).history.limit)),
  ).catch(() => {})
}

/** Runs a tab's statement `fn` and records it in the history: with its counts if it succeeds, its error if it fails. */
export async function withHistory<
  T extends { durationMs: number; affectedRows?: number; resultSets?: { rows: unknown[] }[] },
>(connectionId: string, sql: string, fn: () => Promise<T>): Promise<T> {
  const executedAt = new Date().toISOString()
  try {
    const result = await fn()
    const { durationMs, affectedRows, resultSets } = result
    recordHistory({
      connectionId,
      sql,
      executedAt,
      durationMs,
      rowCount: resultSets?.at(-1)?.rows.length,
      affectedRows,
    })
    return result
  } catch (e) {
    const durationMs = Date.now() - Date.parse(executedAt)
    recordHistory({ connectionId, sql, executedAt, durationMs, error: (e as Error).message })
    throw e
  }
}
