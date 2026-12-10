import { quoteIdent } from '../sql/literals.ts'
import type { SplitDialect } from '../sql/split.ts'
import { AppError, type Session } from '../types/index.ts'

export { quoteIdent }

export const qualified = (dialect: SplitDialect, schema: string, name: string) =>
  `${quoteIdent(dialect, schema)}.${quoteIdent(dialect, name)}`

/**
 * String literal. In MySQL a backslash means something else under NO_BACKSLASH_ESCAPES, so a string with one is
 * written as hex with a character set introducer, which reads the same in both modes.
 */
export function stringLiteral(dialect: SplitDialect, s: string): string {
  if (dialect === 'mysql' && s.includes('\\')) return `_utf8mb4 X'${Buffer.from(s).toString('hex')}'`
  const quoted = `'${s.replaceAll("'", "''")}'`
  return dialect === 'mssql' ? `N${quoted}` : quoted
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Rewrites the qualifiers `from.`, `"from".`, `` `from`. `` and `[from].` to `to`, in the quoting the text used.
 * Names match case-insensitively except in PostgreSQL.
 */
export function replaceSchema(text: string, from: string, to: string, dialect: SplitDialect): string {
  const name = escapeRegExp(from)
  const pattern = new RegExp(
    `(?<![\\w$."\`\\]])(?:${name}|"${escapeRegExp(from.replaceAll('"', '""'))}"|\`${name}\`|\\[${name}\\])\\.`,
    dialect === 'postgres' ? 'g' : 'gi',
  )
  return text.replace(pattern, (match) => `${/^\w/.test(match) && /^\w+$/.test(to) ? to : quoteIdent(dialect, to)}.`)
}

/** Result of a catalog query as objects. */
export async function query<T = Record<string, unknown>>(session: Session, sql: string): Promise<T[]> {
  const [set] = (await session.execute(sql, { rowLimit: 1_000_000 })).resultSets
  if (!set) return []
  if (set.truncated) throw new AppError('compareTooLarge', 'The catalog has too many entries to compare.')
  return set.rows.map((row) => Object.fromEntries(set.columns.map((c, i) => [c.name, row[i]]))) as T[]
}

/** Whitespace collapsed and a trailing semicolon removed, for comparing definitions. */
export const normalize = (sql: string) => sql.replace(/\s+/g, ' ').trim().replace(/;$/, '')

/** Truthy values of catalog columns: booleans arrive as true or 1 depending on the driver. */
export const flag = (v: unknown) => v === true || v === 1 || v === '1' || v === 't'

/** `create view <name>` of a SQL Server view definition (also `create or alter`), with the possibly qualified name. */
export const MSSQL_VIEW_HEAD =
  /^\s*create\s+(?:or\s+alter\s+)?view\s+(?:(?:\[[^\]]+\]|\w+)\s*\.\s*)?(?:\[[^\]]+\]|\w+)/i
