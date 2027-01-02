// SQL tokens: identifiers (quoted ones unquoted) and punctuation, strings and comments skipped; the names a query uses
import { sqlDialects } from '../../engines/index.ts'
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

/** The lowercased unquoted identifier at `i`, i.e. what may be a keyword. */
function word(list: Token[], i: number): string | undefined {
  const t = list[i]
  return t?.ident && !t.quoted ? t.text.toLowerCase() : undefined
}

const isPunct = (list: Token[], i: number, text: string) => !list[i]?.ident && list[i]?.text === text

/**
 * Positions of `from` and `join` that no table follows: FROM in a function call (`trim(both from x)`), i.e. inside
 * parentheses without a SELECT before it, `is distinct from x` and ClickHouse's `array join x`.
 */
function noTableKeywords(list: Token[]): Set<number> {
  const found = new Set<number>()
  // Per open parenthesis (and the top level): whether it holds a query of its own.
  const query = [true]
  list.forEach((_, i) => {
    const w = word(list, i)
    if (isPunct(list, i, '(')) query.push(false)
    else if (isPunct(list, i, ')')) {
      if (query.length > 1) query.pop()
    } else if (w === 'select') query[query.length - 1] = true
    else if (w === 'from') {
      const compares = word(list, i - 1) === 'distinct' && ['is', 'not'].includes(word(list, i - 2) ?? '')
      if (!query.at(-1) || compares) found.add(i)
    } else if (w === 'join' && word(list, i - 1) === 'array') found.add(i)
  })
  return found
}

/**
 * Identifiers of `sql` that may name a column: not a qualifier before `.`, not a function before `(`, not a table
 * after FROM, JOIN, UPDATE, INTO or TABLE (also schema-qualified).
 */
export function columnCandidates(sql: string, dialect: SplitDialect): string[] {
  const list = tokens(sql, dialect)
  const noTable = noTableKeywords(list)
  return list.flatMap((t, i) => {
    if (!t.ident || list[i + 1]?.text === '.' || list[i + 1]?.text === '(') return []
    let k = i
    while (list[k - 1]?.text === '.' && list[k - 2]?.ident) k -= 2
    return TABLE_KEYWORDS.has(word(list, k - 1) ?? '') && !noTable.has(k - 1) ? [] : [t.text]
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
        // DuckDB's prefix alias: `from x: customers`.
        if (list[j + 1]?.text === ':') {
          names.add(lower(j)!)
          j += 2
          continue
        }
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

// Words before a parenthesis that are neither a table nor its alias: `x in (a)`, `over (w)`, `grouping sets (a)`.
const NOT_LIST_NAME = new Set([
  ...NOT_ALIAS,
  ...'and as between by case distinct div else end exists filter from ilike in is like mod not or over'.split(' '),
  ...'regexp rlike sets similar some then to when within xor'.split(' '),
])

// Words that can follow the `*` of a select list; after the `*` of a multiplication comes an operand. The last ones
// are DuckDB's and ClickHouse's `* exclude (a)`, `* like 'a%'` and `*columns('a')`.
const AFTER_STAR = new Set(
  (
    'from where group having order limit offset fetch window qualify for into union intersect except minus option ' +
    'settings format exclude replace rename apply like ilike not similar glob columns'
  ).split(' '),
)

const SET_OPERATORS = new Set(['union', 'intersect', 'except', 'minus'])

/** Whether the parenthesis closed at `close` holds joined tables (`(a join b)`), not a query or arguments. */
function holdsJoin(list: Token[], close: number): boolean {
  let depth = 0
  let join = false
  for (let i = close; i >= 0; i--) {
    if (isPunct(list, i, ')')) depth++
    else if (isPunct(list, i, '(')) {
      if (!--depth) break
    } else if (depth === 1 && word(list, i) === 'select') return false
    else if (depth === 1 && word(list, i) === 'join') join = true
  }
  return join
}

/** The column alias list after the name at `i`, if any: whether it renames columns of tables (not of a subquery). */
function aliasList(list: Token[], i: number): { table: boolean } | undefined {
  if (!list[i]?.ident || !isPunct(list, i + 1, '(')) return
  let end = i + 2
  while (list[end]?.ident && isPunct(list, end + 1, ',')) end += 2
  if (!list[end]?.ident || !isPunct(list, end + 1, ')')) return
  // A CTE: `t(a, b) as [not] [materialized] (`.
  const next = word(list, end + 3)
  if (word(list, end + 2) === 'as') {
    if (isPunct(list, end + 3, '(') || next === 'materialized' || next === 'not') return { table: false }
  }
  if (NOT_LIST_NAME.has(word(list, i) ?? '')) return
  let k = word(list, i - 1) === 'as' ? i - 2 : i - 1
  if (isPunct(list, k, ')')) return { table: holdsJoin(list, k) }
  // The alias of a table: `from s.t c(a, b)`.
  if (!list[k]?.ident || NOT_LIST_NAME.has(word(list, k) ?? '')) return
  while (isPunct(list, k - 1, '.') && list[k - 2]?.ident) k -= 2
  const before = word(list, k - 1)
  if (['from', 'join', 'only', 'lateral'].includes(before ?? '') || isPunct(list, k - 1, ',')) return { table: true }
  if (isPunct(list, k - 1, '(')) return { table: true }
}

/** Index of the parenthesis that opens the one closed at `close`. */
function openOf(list: Token[], close: number): number {
  let depth = 0
  for (let i = close; i >= 0; i--) {
    if (isPunct(list, i, ')')) depth++
    else if (isPunct(list, i, '(') && !--depth) return i
  }
  return -1
}

/** Whether the token at `i` follows UNION, INTERSECT or EXCEPT (with `all`, `distinct` or `by name`). */
function afterSetOperator(list: Token[], i: number): boolean {
  let k = i - 1
  while (['all', 'distinct', 'by', 'name'].includes(word(list, k) ?? '')) k--
  return SET_OPERATORS.has(word(list, k) ?? '')
}

/** An open parenthesis (or the top level) as `renamesColumns` sees it. */
interface Level {
  /** A later branch of a set operator, or inside one. */
  later: boolean
  /** A subquery used as a value (`select (…)`, `x in (…)`), not as a table. */
  value: boolean
  /** Has a SELECT of its own, so it is no argument list. */
  query: boolean
  /** Inside the FROM clause. */
  from: boolean
}

/** Whether a query in the parenthesis at `i` would be a value, not a table of FROM, JOIN, WITH or EXISTS. */
function opensValue(list: Token[], i: number, parent: Level, noTable: Set<number>): boolean {
  if (!i) return false
  if (isPunct(list, i - 1, '(') || afterSetOperator(list, i)) return parent.value
  const w = word(list, i - 1) ?? ''
  if (['from', 'join', 'lateral', 'apply'].includes(w)) return noTable.has(i - 1)
  // `from a, (…)` and DuckDB's `from s: (…)`.
  if (parent.from && (isPunct(list, i - 1, ',') || isPunct(list, i - 1, ':'))) return false
  return !['as', 'materialized', 'exists'].includes(w)
}

/** Index of the first qualifier of the `*` at `i`: of `s` in `s.t.*`, `i` for a plain `*`. */
function starStart(list: Token[], i: number): number {
  let k = i
  while (isPunct(list, k - 1, '.') && list[k - 2]?.ident) k -= 2
  return k
}

/** Whether the `*` at `i` can only be a star, not the multiplication of what precedes it. */
function startsItem(list: Token[], i: number): boolean {
  const k = starStart(list, i)
  if (k === 0 || ['(', ',', ':', '[', '{'].some((p) => isPunct(list, k - 1, p))) return true
  if (['select', 'distinct', 'all'].includes(word(list, k - 1) ?? '')) return true
  // `distinct on (a) *`
  if (!isPunct(list, k - 1, ')')) return false
  const open = openOf(list, k - 1)
  return word(list, open - 1) === 'on' && word(list, open - 2) === 'distinct'
}

// Modifiers between a `*` and what follows it (DuckDB); the first ones may name a column without parentheses.
const STAR_MODIFIERS = new Set(['exclude', 'replace', 'rename', 'like', 'ilike', 'not', 'similar', 'to', 'glob'])

/** Whether the `*` at `i` gets an alias (`* as x`, `c.* x`, `x: *`), which DuckDB takes as the name of its column. */
function starAlias(list: Token[], i: number): boolean {
  const before = starStart(list, i) - 1
  if (isPunct(list, before, ':') && !isPunct(list, before - 1, ':')) return true
  let j = i + 1
  while (isPunct(list, j, ')')) j++
  for (let w = word(list, j); w && STAR_MODIFIERS.has(w); w = word(list, j)) {
    j++
    if (isPunct(list, j, '(')) j = afterClose(list, j)
    else if (['exclude', 'replace', 'rename'].includes(w) && word(list, j) !== 'as') j++
  }
  const next = word(list, j)
  return !!list[j]?.ident && !AFTER_STAR.has(next ?? '') && !['using', 'returning'].includes(next ?? '')
}

// Before a `c.*` that is compared or computed with, not a select item.
const BEFORE_VALUE = new Set(['where', 'and', 'or', 'not', 'on', 'when', 'then', 'else', 'case', 'having'])
const OPERATOR = /^[:=<>!|+\-/~^]$/

/** Whether the `c.*` at `i` is a whole row in an expression: `c.*::text`, `where c.* > x`. */
function starInExpression(list: Token[], i: number): boolean {
  let k = starStart(list, i) - 1
  if (k === i - 1) return false
  while (isPunct(list, k, '(')) k--
  let j = i + 1
  while (isPunct(list, j, ')')) j++
  const operator = (n: number) => !list[n]?.ident && OPERATOR.test(list[n]?.text ?? '')
  return (
    BEFORE_VALUE.has(word(list, k) ?? '') ||
    operator(k) ||
    operator(j) ||
    ['is', 'in', 'between'].includes(word(list, j) ?? '')
  )
}

/**
 * Whether the result of `sql` may carry columns of a table under other names, or as one value, which the masking of
 * results would miss: a column alias list on a table (`from customers c(a, b)`), the dialect's `hidesColumns`, and a
 * `*` that
 * - has an alias (`* as x`),
 * - is in a later branch of UNION, INTERSECT or EXCEPT (the first branch names the columns),
 * - is in a query with any column alias list (`with t(a, b) as (select * …)`),
 * - is in a subquery used as a value (`select (select * from t) as x`),
 * - is an argument of a function or part of an expression (`concat(c.*)`, `c.*::text`).
 * `count(*)` and `exists (select * …)` return no columns.
 */
export function renamesColumns(sql: string, dialect: SplitDialect): boolean {
  const list = tokens(sql, dialect)
  const joined = list.map((t) => t.text.toLowerCase()).join(' ')
  if (sqlDialects[dialect].hidesColumns?.test(joined)) return true
  const lists = list.flatMap((_, i) => aliasList(list, i) ?? [])
  if (lists.some((l) => l.table)) return true
  const noTable = noTableKeywords(list)
  // Per open parenthesis, below them the top level.
  const levels: Level[] = [{ later: false, value: false, query: true, from: false }]
  return list.some((_, i) => {
    const level = levels.at(-1)!
    const w = word(list, i)
    if (isPunct(list, i, '(')) {
      const value = opensValue(list, i, level, noTable)
      levels.push({ later: level.later, value, query: false, from: !value && level.from })
    } else if (isPunct(list, i, ')')) {
      if (levels.length > 1) levels.pop()
    } else if (w && SET_OPERATORS.has(w) && !isPunct(list, i - 1, '*')) {
      // (Not ClickHouse's and DuckDB's `* except (a)`.)
      level.later = true
      let j = i + 1
      while (isPunct(list, j, '(') || ['all', 'distinct', 'by', 'name'].includes(word(list, j) ?? '')) j++
      // `union all from t` and `union all table t` select every column without `*`.
      return word(list, j) === 'from' || word(list, j) === 'table'
    } else if (lists.length && (w === 'table' || (w === 'from' && opensQuery(list, i)))) return true
    // DuckDB's `select (from t)`, not `trim((…) from x)`.
    else if (level.value && (w === 'from' || w === 'table') && isPunct(list, i - 1, '(')) {
      return !['trim', 'substring'].includes(word(list, i - 2) ?? '')
    } else if (w === 'select') {
      level.query = true
      level.from = false
    } else if ((w === 'from' || w === 'join') && !noTable.has(i)) level.from = true
    else if (['where', 'group', 'order', 'having', 'window', 'qualify'].includes(w ?? '')) level.from = false
    else if (isPunct(list, i, '*') && selectsColumns(list, i)) {
      const star = startsItem(list, i)
      if (star && starAlias(list, i)) return true
      return level.later || level.value || !!lists.length || (star && !level.query) || starInExpression(list, i)
    }
    return false
  })
}

/** Whether the `from` at `i` starts a subquery of its own (DuckDB `(from t)`), not `trim(from x)`. */
function opensQuery(list: Token[], i: number): boolean {
  if (!isPunct(list, i - 1, '(')) return false
  return ['as', 'materialized', 'from', 'join'].includes(word(list, i - 2) ?? '') || isPunct(list, i - 2, ',')
}

/** Whether the `*` at `i` stands for columns: no multiplication, `count(*)` or `exists (select *`. */
function selectsColumns(list: Token[], i: number): boolean {
  const closes = isPunct(list, i + 1, ')')
  let k = starStart(list, i)
  if (word(list, k - 1) === 'distinct') k--
  if (closes && isPunct(list, k - 1, '(') && ['count', 'count_big'].includes(word(list, k - 2) ?? '')) return false
  if (word(list, i - 1) === 'select' && isPunct(list, i - 2, '(') && word(list, i - 3) === 'exists') return false
  return (
    !list[i + 1] ||
    closes ||
    [',', ';', ':'].some((p) => isPunct(list, i + 1, p)) ||
    AFTER_STAR.has(word(list, i + 1) ?? '') ||
    (startsItem(list, i) && starAlias(list, i)) ||
    starInExpression(list, i)
  )
}
