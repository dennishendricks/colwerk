// SQL tokens: identifiers (quoted ones unquoted) and punctuation, strings and comments skipped; the names a query uses
import { literalEnd, type SplitDialect } from './split.ts'

const IDENT_START = /[\p{L}_]/u
const IDENT_PART = /[\p{L}\p{N}_$]/u
const TABLE_KEYWORDS = new Set(['from', 'join', 'update', 'into', 'table'])

/** `quoted`: a quoted identifier, never a keyword. */
export type Token = { text: string; ident: boolean; quoted?: true }

/** Identifiers (quoted ones without their quotes) and punctuation of `sql`; strings and comments skipped. */
export function tokens(sql: string, dialect: SplitDialect): Token[] {
  const out: Token[] = []
  let i = 0
  while (i < sql.length) {
    const end = literalEnd(sql, dialect, i)
    const ch = sql[i]!
    if (end !== undefined) {
      const close = ch === '[' ? ']' : ch
      if (ch === '"' || ch === '`' || ch === '[') {
        out.push({ text: sql.slice(i + 1, end - 1).replaceAll(close + close, close), ident: true, quoted: true })
      }
      i = end
    } else if (IDENT_START.test(ch) && (i === 0 || !IDENT_PART.test(sql[i - 1]!))) {
      let j = i + 1
      while (j < sql.length && IDENT_PART.test(sql[j]!)) j++
      out.push({ text: sql.slice(i, j), ident: true })
      i = j
    } else {
      if (!/\s/.test(ch)) out.push({ text: ch, ident: false })
      i++
    }
  }
  return out
}

/**
 * Identifiers of `sql` that may name a column: not a qualifier before `.`, not a function before `(`, not a table
 * after FROM, JOIN, UPDATE, INTO or TABLE (also schema-qualified).
 */
export function columnCandidates(sql: string, dialect: SplitDialect): string[] {
  const list = tokens(sql, dialect)
  return list.flatMap((t, i) => {
    if (!t.ident || list[i + 1]?.text === '.' || list[i + 1]?.text === '(') return []
    let k = i
    while (list[k - 1]?.text === '.' && list[k - 2]?.ident) k -= 2
    const before = list[k - 1]
    return before?.ident && TABLE_KEYWORDS.has(before.text.toLowerCase()) ? [] : [t.text]
  })
}

// Words that can follow a table in FROM or JOIN, so they are no alias.
const NOT_ALIAS = new Set([
  'where',
  'join',
  'inner',
  'left',
  'right',
  'full',
  'cross',
  'natural',
  'outer',
  'on',
  'using',
  'group',
  'order',
  'limit',
  'offset',
  'fetch',
  'union',
  'except',
  'intersect',
  'having',
  'window',
  'for',
  'lateral',
  'tablesample',
  'with',
  'qualify',
  'pivot',
  'unpivot',
  'straight_join',
  'partition',
  'final',
  'sample',
  'prewhere',
  'array',
  'global',
  'any',
  'all',
  'asof',
  'semi',
  'anti',
  'positional',
  'settings',
  'format',
  'into',
  'returning',
  'select',
  'values',
  'option',
  'use',
  'ignore',
  'force',
  'apply',
  'connect',
  'start',
  'lock',
])

/** Index after the parenthesis that closes the one at `open`. */
function afterClose(list: Token[], open: number): number {
  let depth = 0
  for (let i = open; i < list.length; i++) {
    if (list[i]!.text === '(' && !list[i]!.ident) depth++
    else if (list[i]!.text === ')' && !list[i]!.ident && --depth === 0) return i + 1
  }
  return list.length
}

/**
 * Tables, subqueries and their aliases of FROM and JOIN that `sql` uses as a value (`u::text`, `cast(u as text)`,
 * `row_to_json(u)`, `public.users`): Postgres and DuckDB read such a name as the whole row.
 */
export function rowReferences(sql: string, dialect: SplitDialect): string[] {
  const list = tokens(sql, dialect)
  const lower = (i: number) => (list[i]?.ident ? list[i]!.text.toLowerCase() : undefined)
  const names = new Set<string>()
  const defs = new Set<number>()
  // First token inside each open parenthesis: FROM inside a function call (`extract(year from ts)`) names no table.
  const opened: (string | undefined)[] = []
  list.forEach((t, i) => {
    if (!t.ident && t.text === '(') opened.push(lower(i + 1))
    else if (!t.ident && t.text === ')') opened.pop()
    const keyword = lower(i)
    const inCall = opened.length > 0 && !['select', 'with'].includes(opened.at(-1)!)
    if (!(keyword === 'join' || (keyword === 'from' && !inCall))) return
    let j = i + 1
    for (;;) {
      if (list[j]?.text === '(' && !list[j]!.ident) j = afterClose(list, j)
      else if (list[j]?.ident) {
        defs.add(j)
        while (list[j + 1]?.text === '.' && list[j + 2]?.ident) defs.add((j += 2))
        if (list[j + 1]?.text === '(') j = afterClose(list, j + 1)
        else names.add(lower(j++)!)
      } else break
      if (lower(j) === 'as') j++
      const alias = lower(j)
      if (alias && !NOT_ALIAS.has(alias)) {
        names.add(alias)
        defs.add(j++)
      }
      if (keyword !== 'from' || list[j]?.text !== ',') break
      j++
    }
  })
  return list.flatMap((t, i) => {
    if (!t.ident || defs.has(i) || !names.has(t.text.toLowerCase())) return []
    if (list[i + 1]?.text === '.' || list[i + 1]?.text === '(' || lower(i - 1) === 'as') return []
    // A CTE or window definition: `x as (`.
    if (lower(i + 1) === 'as' && list[i + 2]?.text === '(') return []
    // `a.b` is column b of table a; `public.users` (qualifier not in FROM) may be the whole row of users.
    if (list[i - 1]?.text === '.' && names.has(lower(i - 2) ?? '')) return []
    return [t.text]
  })
}
