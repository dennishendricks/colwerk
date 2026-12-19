// Saved SQL snippets in `snippets.json` in the data directory (see core/data/snippets.ts)
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { defaultDataDir, parseSnippets, serializer, type Snippet, withSnippets, writeAtomic } from '#core'

const file = () => join(defaultDataDir(), 'snippets.json')
// Read and write of one change run before the next one reads: two windows saving at once both stay recorded.
const serialized = serializer()

export async function getSnippets(): Promise<Snippet[]> {
  try {
    return parseSnippets(JSON.parse(await readFile(file(), 'utf8')))
  } catch (e) {
    // A missing or broken file means there are no snippets.
    if ((e as { code?: string }).code === 'ENOENT' || e instanceof SyntaxError) return []
    throw e
  }
}

const update = (change: (snippets: Snippet[]) => Snippet[]): Promise<Snippet[]> =>
  serialized(async () => {
    const snippets = change(await getSnippets())
    await writeAtomic(file(), JSON.stringify(snippets, null, 2))
    return snippets
  })

/** Saves `added` (see withSnippets); returns all snippets. */
export const saveSnippets = (added: Snippet[]) => update((snippets) => withSnippets(snippets, added))

/** Removes the snippet `id`; returns the others. */
export const removeSnippet = (id: string) => update((snippets) => snippets.filter((s) => s.id !== id))
