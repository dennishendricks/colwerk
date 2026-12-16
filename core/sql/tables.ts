// Finds the tables a query names after FROM, JOIN, UPDATE and INTO
import type { SplitDialect } from './split.ts'
import { tokens } from './tokens.ts'

export interface TableRef {
  schema?: string
  name: string
}

const KEYWORDS = new Set(['from', 'join', 'update', 'into'])

/** Tables named after `from`, `join`, `update` and `into` (without duplicates), e.g. to load their columns. */
export function referencedTables(sql: string, dialect: SplitDialect): TableRef[] {
  const list = tokens(sql, dialect)
  const refs = new Map<string, TableRef>()
  list.forEach((t, i) => {
    const first = list[i + 1]
    if (!t.ident || t.quoted || !KEYWORDS.has(t.text.toLowerCase()) || !first?.ident) return
    const dot = list[i + 2]
    const second = dot && !dot.ident && dot.text === '.' && list[i + 3]?.ident ? list[i + 3] : undefined
    const ref: TableRef = second ? { schema: first.text, name: second.text } : { name: first.text }
    refs.set(JSON.stringify(ref), ref)
  })
  return [...refs.values()]
}
