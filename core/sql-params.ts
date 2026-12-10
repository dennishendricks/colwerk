// Query variables `${name}` and bound parameters: the uses in a statement and their dialect's placeholders
import { type SplitDialect, sqlDialects } from '../engines/index.ts'
import { literalEnd } from './sql-split.ts'

// Why `${name}`: `:name` collides with `::` casts (Postgres, ClickHouse, DuckDB), `:=` (MySQL, DuckDB), slices and
// struct literals. `${` cannot start a Postgres dollar quote (tag characters exclude `{`) and is not ClickHouse's
// `{name:Type}`; `$1` and `$name` (Postgres/DuckDB parameters) stay untouched because the brace is required.

export const paramTypes = ['text', 'number', 'boolean', 'date', 'timestamp'] as const
export type ParamType = (typeof paramTypes)[number]

/**
 * Value of a variable that is bound instead of replaced as text. `value` as entered (dates `YYYY-MM-DD`, timestamps
 * `YYYY-MM-DD HH:MM:SS[.fff]`, booleans `true`/`false`); null binds NULL.
 */
export interface QueryParam {
  type: ParamType
  value: string | null
}

/** Bound variables by name; their `${name}` uses stay in the SQL up to the driver. */
export type QueryParams = Record<string, QueryParam>

export interface VariableUse {
  name: string
  /** Offsets of the whole `${name}` in the SQL. */
  from: number
  to: number
  /** Inside a string literal (`'${day}'`): always replaced as text, a placeholder there would be text too. */
  quoted: boolean
}

const VARIABLE = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g

/**
 * Variables in code and inside single-quoted strings (so `'${day}'` works), not in comments, quoted identifiers or
 * dollar-quoted bodies, which the SQL splitter's literal detection skips.
 */
export function findVariables(sql: string, dialect: SplitDialect): VariableUse[] {
  const uses: VariableUse[] = []
  const scan = (from: number, to: number, quoted: boolean) => {
    for (const m of sql.slice(from, to).matchAll(VARIABLE))
      uses.push({ name: m[1]!, from: from + m.index, to: from + m.index + m[0].length, quoted })
  }
  let i = 0
  let code = 0
  while (i < sql.length) {
    const end = literalEnd(sql, dialect, i)
    if (end === undefined) {
      i++
      continue
    }
    scan(code, i, false)
    if (sql[i] === "'") scan(i, end, true)
    code = i = end
  }
  scan(code, sql.length, false)
  return uses
}

/** A statement ready for the driver: placeholders instead of the bound uses, their values in order. */
export interface BoundStatement {
  sql: string
  values: QueryParam[]
  /** Maps a position in `sql` back to the statement passed in; inside a placeholder it is the start of the `${…}`. */
  offset: (position: number) => number
}

/**
 * Replaces the uses of `params` in one statement (or SQL Server batch) by the dialect's positional placeholders
 * (`param(n, value)`), each use a parameter of its own. Without params the statement stays as it is.
 */
export function bindParams(sql: string, dialect: SplitDialect, params?: QueryParams): BoundStatement {
  const uses = params ? findVariables(sql, dialect).filter((u) => !u.quoted && Object.hasOwn(params, u.name)) : []
  if (!uses.length) return { sql, values: [], offset: (position) => position }
  const d = sqlDialects[dialect]
  const values: QueryParam[] = []
  const marks: { from: number; to: number; original: VariableUse }[] = []
  let out = ''
  let at = 0
  for (const u of uses) {
    const given = params![u.name]!
    const p =
      given.type === 'timestamp' && given.value !== null ? { ...given, value: given.value.replace('T', ' ') } : given
    values.push(p)
    out += sql.slice(at, u.from)
    const placeholder = d.param(values.length, p)
    marks.push({ from: out.length, to: out.length + placeholder.length, original: u })
    out += placeholder
    at = u.to
  }
  out += sql.slice(at)
  return {
    sql: out,
    values,
    offset(position) {
      let shift = 0
      for (const m of marks) {
        if (position < m.from) break
        if (position < m.to) return m.original.from
        shift = m.original.to - m.to
      }
      return position + shift
    },
  }
}

/** The value as a JavaScript value for drivers that bind by type: numbers that survive the round trip, booleans. */
export function jsValue({ type, value }: QueryParam): string | number | boolean | null {
  if (value === null) return null
  if (type === 'boolean') return value === 'true'
  if (type === 'number' && String(Number(value)) === value.trim()) return Number(value)
  return value
}
