// Saved SQL snippets in `snippets.json` in the data directory (see core/data/snippets.ts)
import { join } from 'node:path'
import { defaultDataDir, parseSnippets, readJsonFile, serializer, type Snippet, withSnippets, writeAtomic } from '#core'

const file = () => join(defaultDataDir(), 'snippets.json')
// Read and write of one change run before the next one reads: two windows saving at once both stay recorded.
const serialized = serializer()

// The list itself, or an export file of it copied into the data directory.
const valid = (value: unknown): value is unknown =>
  Array.isArray(value) || Array.isArray((value as { snippets?: unknown } | null)?.snippets)

// A damaged file counts as missing: moved aside, so the next save does not overwrite it.
const load = async () => parseSnippets(await readJsonFile(file(), valid))

export const getSnippets = () => serialized(load)

const update = (change: (snippets: Snippet[]) => Snippet[]): Promise<Snippet[]> =>
  serialized(async () => {
    const snippets = change(await load())
    await writeAtomic(file(), JSON.stringify(snippets, null, 2))
    return snippets
  })

/** Saves `added` (see withSnippets); returns all snippets. */
export const saveSnippets = (added: Snippet[]) => update((snippets) => withSnippets(snippets, added))

/** Removes the snippet `id`; returns the others. */
export const removeSnippet = (id: string) => update((snippets) => snippets.filter((s) => s.id !== id))
