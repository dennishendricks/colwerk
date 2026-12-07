// Query history in history.json: reading, recording and clearing, one write at a time
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { addToHistory, defaultDataDir, type HistoryEntry, serializer, writeAtomic } from '#core'

// Executed tab queries, kept in a file like the workspace (see workspace.post.ts).

let history: HistoryEntry[] | undefined
// Reads and writes run one after another: several tabs may finish at the same time.
const serialized = serializer()

async function load(): Promise<HistoryEntry[]> {
  if (history) return history
  try {
    history = JSON.parse(await readFile(join(defaultDataDir(), 'history.json'), 'utf8')) as HistoryEntry[]
  } catch (e) {
    if ((e as { code?: string }).code !== 'ENOENT') throw e
    history = []
  }
  return history
}

async function save(entries: HistoryEntry[]) {
  await writeAtomic(join(defaultDataDir(), 'history.json'), JSON.stringify(entries))
  history = entries
}

export const getHistory = () => serialized(load)

export const clearHistory = () => serialized(() => save([]))

/** Never fails: a history that cannot be written must not break the query. */
export function recordHistory(entry: Omit<HistoryEntry, 'id'>): void {
  serialized(async () =>
    save(addToHistory(await load(), { id: crypto.randomUUID(), ...entry }, (await getSettings()).history.limit)),
  ).catch(() => {})
}
