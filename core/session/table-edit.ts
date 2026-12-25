// Editing result rows: whether a result is editable, its table and key, and the DELETE, UPDATE and INSERT statements of
// the changes
import { editDialects, sqlDialects } from '../../engines/index.ts'
import { quoteIdent } from '../sql/literals.ts'
import { canonicalType } from '../transfer/import-sql.ts'
import { maskLiterals, type SplitDialect, splitStatements } from '../sql/split.ts'
import {
  AppError,
  type CellValue,
  type ColumnInfo,
  type ConnectionConfig,
  type DbError,
  type IndexInfo,
  type ResultColumn,
  type Session,
} from '../types/index.ts'
import { CONNECTION_LOST, withTimeout } from './utils.ts'

// Engines with `supportsEditing` in their manifests.
export { editDialects } from '../../engines/index.ts'

/** Why the results of a connection cannot be edited, undefined if they can. The one place that decides it per connection. */
export function editBlocker(
  connection: Pick<ConnectionConfig, 'dialect' | 'readOnly'>,
): 'connection' | 'dialect' | undefined {
  if (connection.readOnly) return 'connection'
  if (!editDialects.includes(connection.dialect)) return 'dialect'
}

// Words that end the table reference, and words that make the query more than a plain read of one table.
const AFTER_TABLE = new Set(['where', 'order', 'limit', 'offset', 'fetch', 'for', 'option', 'qualify'])
const NOT_PLAIN = new Set(['distinct', 'union', 'intersect', 'except', 'group', 'having', 'window', 'join', 'into'])

function unquote(ident: string): string {
  const close = { '"': '"', '`': '`', '[': ']' }[ident[0]!]
  return close ? ident.slice(1, -1).replaceAll(close + close, close) : ident
}

/** The table of a plain single-table SELECT (no joins, grouping, set operations or derived tables), else undefined. */
export function singleTableSource(sql: string, dialect: SplitDialect): { schema?: string; name: string } | undefined {
  const ranges = splitStatements(sql, dialect)
  if (ranges.length !== 1) return
  const text = sql.slice(ranges[0]!.from, ranges[0]!.to)
  // On the masked text quoted identifiers are `___`, so `[\w$]+` matches them too; the names are read from `text`.
  const masked = maskLiterals(text, dialect).toLowerCase()
  // Depth-0 tokens only: what is inside parentheses (subqueries, function arguments) does not matter.
  const tokens: { word: string; at: number }[] = []
  let depth = 0
  for (const m of masked.matchAll(/[(),.]|[\w$]+/g)) {
    if (m[0] === ')') depth--
    else if (depth === 0) tokens.push({ word: m[0], at: m.index })
    if (m[0] === '(') depth++
  }
  const words = tokens.map((t) => t.word)
  const from = words.indexOf('from')
  if (
    words[0] !== 'select' ||
    from < 0 ||
    words.indexOf('from', from + 1) >= 0 ||
    words.some((w) => NOT_PLAIN.has(w))
  ) {
    return
  }
  const ident = (i: number) =>
    /^[\w$]/.test(words[i] ?? '') ? unquote(text.slice(tokens[i]!.at, tokens[i]!.at + words[i]!.length)) : undefined
  let i = from + 1
  const first = ident(i++)
  if (first === undefined) return
  let schema: string | undefined
  let name = first
  if (words[i] === '.') {
    const second = ident(i + 1)
    if (second === undefined) return
    ;[schema, name] = [first, second]
    i += 2
  }
  if (words[i] === 'as') {
    if (ident(i + 1) === undefined) return
    i += 2
  } else if (ident(i) !== undefined && !AFTER_TABLE.has(words[i]!)) i++
  if (i < words.length && !AFTER_TABLE.has(words[i]!)) return
  return schema === undefined ? { name } : { schema, name }
}

export interface EditColumn {
  name: string
  type: string
  nullable: boolean
}
export interface EditTarget {
  dialect: SplitDialect
  schema: string
  table: string
  /** Per result column: the table column it shows, undefined when it cannot be edited (expressions, binary, …). */
  columns: (EditColumn | undefined)[]
  /** Result column indexes of the primary or unique key. */
  key: number[]
}
export type EditBlock = 'connection' | 'dialect' | 'query' | 'view' | 'noKey' | 'keyMissing'

// Binary, geometry, collections, and types the database fills itself.
const READ_ONLY_TYPE =
  /\[\]$|^(list|struct|map|union)\b|geometry|geography|bytea|blob|binary|image|hierarchyid|sql_variant|rowversion/i
const readOnlyType = (type: string, dialect: SplitDialect) =>
  READ_ONLY_TYPE.test(type) || !!sqlDialects[dialect].readOnlyType?.test(type)

/** Maps the result columns onto the table and picks its key; `columns` of `keyMissing` names the missing key columns. */
export function buildEditTarget(
  dialect: SplitDialect,
  schema: string,
  table: string,
  result: ResultColumn[],
  columns: ColumnInfo[],
  indexes: IndexInfo[],
): { target: EditTarget } | { block: 'noKey' } | { block: 'keyMissing'; columns: string[] } {
  const used = new Set<ColumnInfo>()
  const mapped = result.map((r): EditColumn | undefined => {
    const exact = columns.find((c) => c.name === r.name)
    const loose = columns.filter((c) => c.name.toLowerCase() === r.name.toLowerCase())
    const column = exact ?? (loose.length === 1 ? loose[0] : undefined)
    if (!column || used.has(column) || readOnlyType(column.type, dialect)) return undefined
    used.add(column)
    return { name: column.name, type: column.type, nullable: column.nullable }
  })
  const primary = columns.filter((c) => c.primaryKey)
  const unique = indexes
    .filter((x) => x.unique && !x.primary)
    .map((x) => x.columns.map((name) => columns.find((c) => c.name === name)))
    .find((cols) => cols.length && cols.every((c) => c && !c.nullable))
  const key = (primary.length ? primary : (unique as ColumnInfo[] | undefined)) ?? []
  if (!key.length || key.some((c) => readOnlyType(c.type, dialect))) return { block: 'noKey' }
  const indexesOfKey = key.map((c) => mapped.findIndex((m) => m?.name === c.name))
  const missing = key.filter((_, i) => indexesOfKey[i] === -1).map((c) => c.name)
  if (missing.length) return { block: 'keyMissing', columns: missing }
  return { target: { dialect, schema, table, columns: mapped, key: indexesOfKey } }
}

/** A changed or new value: a value, or the column's default. */
export type EditValue = { value: CellValue } | { default: true }
export interface Changes {
  /** Result row index → result column index → new value. */
  updated: Map<number, Map<number, EditValue>>
  /** New rows, a value per result column. */
  inserted: EditValue[][]
  /** Result row indexes. */
  deleted: Set<number>
}

/** Whether DEFAULT can be set in an existing row (UPDATE … SET c = DEFAULT); new rows can always use it. */
export const canUpdateToDefault = (dialect: SplitDialect) => sqlDialects[dialect].updateToDefault

/** Editor for a column type: boolean select, date input, multi-line text, or single-line text. */
export type EditorKind = 'boolean' | 'date' | 'time' | 'timestamp' | 'timestamptz' | 'long' | 'text'
export function editorKind(column: EditColumn, dialect: SplitDialect, text: string): EditorKind {
  if (sqlDialects[dialect].booleanType.test(column.type)) return 'boolean'
  const { kind } = canonicalType(column.type, dialect)
  if (kind === 'date' || kind === 'time' || kind === 'timestamp' || kind === 'timestamptz') return kind
  if (/json|text|clob|xml/i.test(column.type) || text.length > 100 || text.includes('\n')) return 'long'
  return 'text'
}

/** Literal of a value typed into the grid, whose column type is not known here: numbers and JSON stay text. */
export function sqlLiteral(value: CellValue, dialect: SplitDialect): string {
  const d = sqlDialects[dialect]
  if (value === null) return 'NULL'
  if (typeof value === 'boolean') return d.booleanLiteral(value)
  if (typeof value === 'number') return String(value)
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  return d.stringLiteral(d.editText ? d.editText(text) : text)
}

/** DELETEs, then UPDATEs, then INSERTs; exactly the statements that are executed. */
export function editStatements(target: EditTarget, rows: CellValue[][], changes: Changes): string[] {
  const { dialect, columns } = target
  const q = (name: string) => quoteIdent(dialect, name)
  const into = `${q(target.schema)}.${q(target.table)}`
  const value = (v: EditValue) => ('default' in v ? 'default' : sqlLiteral(v.value, dialect))
  const where = (row: number) =>
    target.key.map((c) => `${q(columns[c]!.name)} = ${sqlLiteral(rows[row]![c] ?? null, dialect)}`).join(' and ')
  const byIndex = (a: number, b: number) => a - b

  const statements = [...changes.deleted].sort(byIndex).map((row) => `delete from ${into} where ${where(row)}`)
  for (const row of [...changes.updated.keys()].sort(byIndex)) {
    const cells = [...changes.updated.get(row)!].sort(([a], [b]) => a - b)
    if (changes.deleted.has(row) || !cells.length) continue
    const set = cells.map(([c, v]) => `${q(columns[c]!.name)} = ${value(v)}`).join(', ')
    statements.push(`update ${into} set ${set} where ${where(row)}`)
  }
  for (const row of changes.inserted) {
    const cells = row.flatMap((v, c) =>
      columns[c] && !('default' in v) ? [[q(columns[c].name), value(v)] as const] : [],
    )
    statements.push(
      cells.length
        ? `insert into ${into} (${cells.map(([name]) => name).join(', ')}) values (${cells.map(([, v]) => v).join(', ')})`
        : `insert into ${into} ${sqlDialects[dialect].insertDefaults}`,
    )
  }
  return statements
}

/**
 * Runs the statements of the changes in one transaction in `s`; a statement that changes no row (changed or deleted
 * meanwhile) rolls back all. A COMMIT that fails (timeout, cancel, lost connection) may have been carried out all the
 * same: `commitUnknown` says so, as a retry could save the changes twice.
 */
export async function saveEdits(
  s: Session,
  dialect: SplitDialect,
  statements: string[],
  timeoutSeconds: number,
): Promise<{ affectedRows: number; durationMs: number }> {
  const started = performance.now()
  const run = (sql: string) => withTimeout(s, timeoutSeconds, () => s.execute(sql, { rowLimit: 1 }))
  let affectedRows = 0
  try {
    await s.execute(sqlDialects[dialect].transaction!.begin, { rowLimit: 1 })
    for (const [i, sql] of statements.entries()) {
      const changed = (await run(sql)).affectedRows ?? 0
      if (!changed) {
        throw new AppError('editRowCount', `Statement ${i + 1} changed no row; nothing was saved.`, {
          params: { n: i + 1 },
        })
      }
      affectedRows += changed
    }
    try {
      await run('commit')
    } catch (e) {
      const { message, code } = e as DbError
      throw new AppError('commitUnknown', `Saving failed during COMMIT (${message}); the changes may have been saved`, {
        code,
        params: { detail: message },
      })
    }
  } catch (e) {
    // A lost session would only queue the rollback; closing it rolls back.
    if (!CONNECTION_LOST.has((e as DbError).code ?? '')) await s.execute('rollback', { rowLimit: 1 }).catch(() => {})
    throw e
  }
  return { affectedRows, durationMs: performance.now() - started }
}
