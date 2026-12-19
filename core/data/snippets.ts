// Saved SQL snippets, stored in `snippets.json` in the data directory and shared as files of the same format
import { type SplitDialect, sqlDialects } from '../../engines/index.ts'

export interface Snippet {
  id: string
  name: string
  description?: string
  sql: string
  /** Only offered for connections that speak this SQL; without it the snippet is offered everywhere. */
  dialect?: SplitDialect
}

const isSnippet = (s: unknown): s is Snippet => {
  const v = s as Partial<Snippet> | null
  return (
    !!v &&
    typeof v.id === 'string' &&
    typeof v.name === 'string' &&
    !!v.name.trim() &&
    typeof v.sql === 'string' &&
    (v.description === undefined || typeof v.description === 'string') &&
    (v.dialect === undefined || Object.hasOwn(sqlDialects, v.dialect))
  )
}

/** The valid snippets of `value`: a list, or a file `{ snippets: [...] }` as written by an export. */
export function parseSnippets(value: unknown): Snippet[] {
  const list = Array.isArray(value) ? value : (value as { snippets?: unknown } | null)?.snippets
  if (!Array.isArray(list)) return []
  return list
    .filter(isSnippet)
    .map(({ id, name, description, sql, dialect }) => ({
      id,
      name,
      description: description || undefined,
      sql,
      dialect,
    }))
}

/**
 * `snippets` with `added` saved: one with the id of a stored snippet replaces it, so does one with the name and
 * dialect of another (an imported file's snippet updates the one it was exported from); the others are appended.
 */
export function withSnippets(snippets: Snippet[], added: Snippet[]): Snippet[] {
  const out = [...snippets]
  for (const s of added) {
    const at = out.findIndex((o) => o.id === s.id || (o.name === s.name && o.dialect === s.dialect))
    if (at === -1) out.push(s)
    else out[at] = { ...s, id: out[at]!.id }
  }
  return out
}
