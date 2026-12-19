// Saved SQL snippets (snippets.json via /api/snippets): the shared list, saving, removing, import and export as a file
import type { SplitDialect } from '#core'
import { parseSnippets, type Snippet } from '~~/core/data/snippets.ts'

const snippets = ref<Snippet[]>([])
let loaded: Promise<void> | undefined

/**
 * A snippet to save (without id) or edit in SnippetSaveModal, open while set; `current`: the SQL of the tab's
 * connection, offered as the dialect to limit a snippet without one to.
 */
export const snippetDraft = ref<Omit<Snippet, 'id'> & { id?: string; current: SplitDialect }>()

// A failed load is tried again by the next caller; `force` reads the changes of other windows.
function load(force = false) {
  if (force) loaded = undefined
  return (loaded ??= api('/api/snippets').then(
    (s) => void (snippets.value = s),
    (e: unknown) => {
      loaded = undefined
      throw e
    },
  ))
}

export function useSnippets() {
  load().catch(() => {})

  /** The snippets offered for connections speaking `dialect`: those limited to it and those without a dialect. */
  const snippetsFor = (dialect: SplitDialect) => snippets.value.filter((s) => !s.dialect || s.dialect === dialect)

  async function save(list: Snippet[]) {
    snippets.value = await api('/api/snippets', { method: 'POST', body: { snippets: list } })
  }

  async function remove(id: string) {
    snippets.value = await api(`/api/snippets/${encodeURIComponent(id)}`, { method: 'DELETE' })
  }

  /** Reads snippets from a file chosen in the open dialog; the number imported, `undefined` if none was chosen. */
  async function importFile(title: string): Promise<number | undefined> {
    const path = await fileDialog('open', title)
    if (!path) return undefined
    const { sql } = await api('/api/files/read', { method: 'POST', body: { path } })
    // Fresh ids: snippets of the file replace stored ones by name and dialect, never by the id of another machine.
    const list = parseSnippets(JSON.parse(sql)).map((s) => ({ ...s, id: crypto.randomUUID() }))
    if (list.length) await save(list)
    return list.length
  }

  /** Writes all snippets to a file chosen in the save dialog; its path, `undefined` if none was chosen. */
  async function exportFile(title: string): Promise<string | undefined> {
    const path = await fileDialog('save', title, 'colwerk-snippets.json')
    if (!path) return undefined
    const text = `${JSON.stringify({ snippets: snippets.value }, null, 2)}\n`
    await api('/api/files/write', { method: 'POST', body: { path, sql: text } })
    return path
  }

  return { snippets: readonly(snippets), reload: () => load(true), snippetsFor, save, remove, importFile, exportFile }
}
