// Contract of a SQL dialect (engines/<name>/dialect.ts), the standard-SQL defaults dialects build on, and helpers
// that work on a dialect object. Pure SQL text, used by app and server; what needs a session is the dialect's runtime
// (core/engine/runtime.ts). Imports nothing but types, so the engines can import it without a cycle.
import type { QueryParam } from '../sql/params.ts'
import type { CellValue, TableInfo } from '../types/index.ts'

/** How the statement splitter (core/sql/split.ts) reads the dialect's scripts. */
export interface SplitRules {
  /** `;` inside parentheses does not end a statement (`create rule … do (…; …)`). */
  countParens?: boolean
  /** Backslash escapes in strings and double-quoted identifiers. */
  backslashEscapes?: boolean
  /** `#` starts a line comment. */
  hashComments?: boolean
  /** `--` starts a comment only before whitespace or a control character: `1--1` is `1 - -1`. */
  dashCommentNeedsSpace?: boolean
  /** Block comments nest. */
  nestedComments?: boolean
  /** `E'…'` escape strings with backslash escapes. */
  escapeStrings?: boolean
  /** `$tag$…$tag$` strings. */
  dollarQuotes?: boolean
  /** Backtick-quoted identifiers, `escaped`: with backslash escapes. */
  backticks?: 'plain' | 'escaped'
  /** `[…]` identifiers. */
  brackets?: boolean
  /** Alternative quoting `q'[…]'` (also `nq'…'`). */
  alternativeQuotes?: boolean
  /** Double quotes enclose strings, not identifiers. */
  doubleQuotedStrings?: boolean
  /** Start of routines and triggers whose body contains `;` itself; tested on the masked, lowercased statement. */
  routine?: RegExp
  /** A routine's body runs to the end of the batch (or `/` line), not to its `end`. */
  routineToBatchEnd?: boolean
  /** `DELIMITER` lines of the client: the following statements end at the new delimiter. */
  delimiterDirective?: boolean
  /** `GO [count]` on its own line ends a batch. */
  goBatches?: boolean
  /** `/` on its own line ends a statement. */
  slashLines?: boolean
  /** `;` is optional, so blank lines separate statements too (statement under the cursor). */
  optionalSemicolons?: boolean
  // Comments starting with `/*!` or `/*M!` are code the server runs.
  /** Executable comments (see above): code, not comments. */
  executableComments?: boolean
  /**
   * Words that start a statement, for dialects where `;` is optional: a second one at the top level of a statement
   * starts another one (`select 1 commit`), so read-only checks refuse it.
   */
  statementKeywords?: RegExp
  /** Phrases that read like writes but only name columns or pick an algorithm; removed before read-only checks. */
  readOnlyNoise?: RegExp
  /**
   * Statements and phrases that write although no common write word names them (`set global`, `checkpoint`); tested on
   * the masked, lowercased statement by the read-only checks.
   */
  writePhrases?: RegExp
}

/** Dialect-independent column type of the data import (core/transfer/import-sql.ts). */
export type Canonical =
  { kind: SimpleKind } | { kind: 'decimal'; precision?: number; scale?: number } | { kind: 'text'; length?: number }

export type SimpleKind =
  | 'boolean'
  | 'smallint'
  | 'integer'
  | 'bigint'
  | 'real'
  | 'double'
  | 'date'
  | 'time'
  | 'timestamp'
  | 'timestamptz'
  | 'uuid'
  | 'json'
  | 'binary'

export interface ImportColumn {
  name: string
  type: string
}

export interface SqlDialect {
  id: string
  split: SplitRules
  /**
   * Syntax that reads columns without naming them (`columns(…)`, functions that run SQL from a string), which the
   * masking of MCP results cannot follow. Tested on the lowercased tokens of the query joined by blanks, so comments
   * and strings are gone and quoted names count too (core/sql/tokens.ts).
   */
  hidesColumns?: RegExp
  /** Unquoted names that mean the same name, so generated SQL needs no quotes (Postgres folds to lower case). */
  plainIdent: RegExp
  /** Quoted identifier; always quoted, so reserved words and any case survive. */
  quoteIdent(name: string): string
  /** Names that differ only in case are different objects (compare matches names exactly, not case-insensitively). */
  caseSensitiveNames: boolean
  stringLiteral(value: string): string
  booleanLiteral(value: boolean): string
  /** Literal of binary data, `hex` without `0x`. */
  binaryLiteral(hex: string): string
  /** Literal of an ISO 8601 timestamp; `digits` of its fraction of a second. */
  timestampLiteral(value: string, digits: number): string
  /** Text typed into the result grid as it goes into a string literal (MySQL: timestamps without `T` and `Z`). */
  editText?(text: string): string
  /** Rows a single INSERT … VALUES may hold. */
  maxInsertRows: number
  /**
   * The n-th positional parameter (1-based) of a statement template, or of a statement with bound variables
   * (core/sql/params.ts), then with the `bound` value, for dialects whose placeholder carries a type.
   */
  param(n: number, bound?: QueryParam): string
  /** SELECT of the first `n` rows. */
  selectFirst(columns: string, from: string, n: number): string
  /** Statements of a transaction; undefined: the database has none. */
  transaction?: { begin: string; commit: string; rollback: string }
  /** CREATE TABLE and TRUNCATE roll back with the transaction (MySQL, Oracle, SAP HANA: they commit it). */
  transactionalDdl: boolean
  /**
   * Puts a session of MCP clients into a state that refuses writes (server/utils/mcp.ts), usually a transaction that
   * is never committed: closing the session rolls back whatever the statement changed. Second line of defence behind
   * `isSelectStatement`, which is a text heuristic.
   */
  readOnlyGuard: string
  /** Cheap statement that needs a round trip, to check an idle session before it is used (core/session/workbench.ts). */
  ping: string
  // Data import (core/transfer/import-sql.ts)
  /** Canonical type of a type name as this dialect's driver reports it, before the generic rules; `lower` lowercased. */
  sourceType?(name: string, lower: string): Canonical | undefined
  types: Record<SimpleKind, string>
  decimalType(c: { precision?: number; scale?: number }): string
  /** Text column, `key`: part of the primary key. */
  textType(length: number | undefined, key: boolean): string
  createTable?(table: string, columns: (ImportColumn & { key: boolean })[]): string
  truncate(table: string): string
  // Schema tree (app/composables/schema-tree-actions.ts)
  /** DROP of a table or view; `table` qualified and quoted. */
  drop(table: string, kind: TableInfo['kind']): string
  /** Renames a table or view within its schema; the names unquoted. */
  rename(schema: string, name: string, newName: string, kind: TableInfo['kind']): string
  /** One statement inserting `rows` and updating those whose `keys` exist; undefined: no upserts. */
  upsert?(table: string[], columns: ImportColumn[], keys: string[], rows: CellValue[][]): string
  // Editing in the result grid (core/session/table-edit.ts)
  booleanType: RegExp
  /** Types the grid cannot write, beyond the generated and computed ones. */
  readOnlyType?: RegExp
  /** UPDATE … SET c = DEFAULT is accepted. */
  updateToDefault: boolean
  /** Tail of an INSERT of a row with only default values. */
  insertDefaults: string
  // Execution plans (core/analysis/plans.ts, run by the dialect's runtime)
  /** The plan with runtime statistics is available (the runtime's `explain` with `analyze`). */
  analyze: boolean
  /**
   * Statistics of every column of a query's result, one row per column with `column_name` (DuckDB's SUMMARIZE), for
   * the column profile of the result grid; undefined: the profile covers only the rows loaded.
   */
  summarize?(query: string): string
  // Column statistics (core/analysis/column-stats.ts)
  /** Clause after a table name that reads a random `percent` (0-100) of its pages, not every row (TABLESAMPLE SYSTEM). */
  tableSample?(percent: number): string
  /** Statement that gathers the statistics of a table, shown to the user, never run. */
  gatherStats?(schema: string, table: string): string
  /**
   * Plans are checked for full scans (the runtime's `planScans`); `dml`: INSERT, UPDATE and DELETE are checked too.
   * Undefined: embedded and columnar engines scan as their normal access path.
   */
  planCheck?: { dml: boolean }
  // Editor (app/utils/sql-lint.ts)
  lint: {
    /** Unknown tables and columns are mistakes (the loaded schema is the truth). */
    checkNames: boolean
    /** Catalog tables that are not listed as tables of a schema. */
    systemTablePrefix?: string
  }
}

const doubled = (value: string, quote: string) => value.replaceAll(quote, quote + quote)

/** Defaults of standard SQL; a dialect spreads them and overrides what differs. */
export const standard: Omit<SqlDialect, 'id' | 'types' | 'decimalType' | 'textType'> = {
  split: {},
  plainIdent: /^[A-Za-z_][A-Za-z0-9_$]*$/,
  quoteIdent: (name) => `"${doubled(name, '"')}"`,
  caseSensitiveNames: false,
  stringLiteral: (value) => `'${doubled(value, "'")}'`,
  booleanLiteral: (value) => (value ? 'TRUE' : 'FALSE'),
  binaryLiteral: (hex) => `X'${hex}'`,
  timestampLiteral(value) {
    return this.stringLiteral(value)
  },
  maxInsertRows: Infinity,
  param: () => '?',
  selectFirst: (columns, from, n) => `select ${columns} from ${from} limit ${n};`,
  transaction: { begin: 'begin transaction', commit: 'commit', rollback: 'rollback' },
  transactionalDdl: true,
  readOnlyGuard: 'set transaction read only',
  ping: 'select 1',
  truncate: (table) => `truncate table ${table}`,
  drop: (table, kind) => `drop ${kind} ${table}`,
  rename(this: SqlDialect, schema: string, name: string, newName: string, kind: TableInfo['kind']) {
    return `alter ${kind} ${qualified(this, [schema, name])} rename to ${this.quoteIdent(newName)}`
  },
  upsert(this: SqlDialect, table: string[], columns: ImportColumn[], keys: string[], rows: CellValue[][]) {
    return onConflictUpsert(this, table, columns, keys, rows)
  },
  booleanType: /^bool(ean)?$/i,
  updateToDefault: false,
  insertDefaults: 'default values',
  analyze: true,
  lint: { checkNames: false },
}

/** `schema.table` (any number of parts), each part quoted. */
export const qualified = (d: SqlDialect, parts: string[]) => parts.map((p) => d.quoteIdent(p)).join('.')

// Wrappers of ClickHouse types (`Nullable(Int32)`) are skipped.
const WRAPPED = /^(?:(?:nullable|lowcardinality)\()*/i
const NUMERIC_TYPE =
  /^(?:u?int\d*|tinyint|smallint|mediumint|bigint|integer|hugeint|uhugeint|ubigint|uinteger|usmallint|utinyint|decimal|smalldecimal|numeric|number|dec|float\d*|binary_float|binary_double|double|real|money|smallmoney)\b/i
const BINARY_TYPE = /^(?:bytea|blob|tinyblob|mediumblob|longblob|binary|varbinary|image|raw|long raw)\b/i
const TEMPORAL_TYPE = /date|time/i
const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i
const HEX = /^0x(?:[0-9a-f]{2})*$/i
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})?$/

/** Literal of `value` for a column of `type` (empty: unknown type, numbers and binary stay strings). */
export function literal(d: SqlDialect, value: CellValue, type = ''): string {
  if (value === null) return 'NULL'
  if (typeof value === 'boolean') return d.booleanLiteral(value)
  if (typeof value === 'number') return String(value)
  // Arrays, structs and maps as JSON text: fits JSON columns, other types may need a cast.
  if (typeof value === 'object') return d.stringLiteral(JSON.stringify(value))
  const t = type.replace(WRAPPED, '')
  if (NUMERIC_TYPE.test(t) && NUMBER.test(value)) return value
  if (BINARY_TYPE.test(t) && HEX.test(value)) return d.binaryLiteral(value.slice(2))
  const ts = TEMPORAL_TYPE.test(t) ? value.match(TIMESTAMP) : null
  if (ts) return d.timestampLiteral(value, ts[1]?.length ?? 0)
  return d.stringLiteral(value)
}

/** `2024-01-02T03:04:05.123456+01:00` → `2024-01-02 02:04:05.123456` (UTC, without zone). */
export function utcText(value: string): string {
  const [, base = '', frac, zone] = value.match(/^(.*?:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})?$/) ?? []
  const shifted = zone && zone !== 'Z' ? new Date(`${base}${zone}`).toISOString().slice(0, 19) : base
  return `${shifted.replace('T', ' ')}${frac ? `.${frac}` : ''}`
}

/** One INSERT of `rows`, whose values are in the order of `columns`; without trailing semicolon. */
export function insertRows(d: SqlDialect, table: string[], columns: ImportColumn[], rows: CellValue[][]): string {
  const values = rows.map((row) => `(${columns.map((c, i) => literal(d, row[i] ?? null, c.type)).join(', ')})`)
  return `insert into ${qualified(d, table)} (${columns.map((c) => d.quoteIdent(c.name)).join(', ')}) values\n  ${values.join(',\n  ')}`
}

/** DECIMAL of at most `max` digits, (38, 10) without precision of the source; `name` of the type. */
export const boundedDecimal =
  (max: number, name = 'decimal') =>
  (c: { precision?: number; scale?: number }) => {
    const precision = Math.min(c.precision ?? 38, max)
    const scale = Math.min(c.precision === undefined ? 10 : (c.scale ?? 0), precision)
    return `${name}(${precision},${scale})`
  }

/** INSERT … ON CONFLICT (PostgreSQL, SQLite, DuckDB). */
export function onConflictUpsert(
  d: SqlDialect,
  table: string[],
  columns: ImportColumn[],
  keys: string[],
  rows: CellValue[][],
): string {
  const q = (name: string) => d.quoteIdent(name)
  const rest = columns.filter((c) => !keys.includes(c.name)).map((c) => c.name)
  const insert = insertRows(d, table, columns, rows)
  const conflict = `on conflict (${keys.map(q).join(', ')})`
  return rest.length
    ? `${insert}\n${conflict} do update set ${rest.map((c) => `${q(c)} = excluded.${q(c)}`).join(', ')}`
    : `${insert}\n${conflict} do nothing`
}

/**
 * MERGE of `rows` into `table` on `keys` (SQL Server, Oracle). `source`: how the rows are written, as a VALUES table
 * constructor or as SELECTs from DUAL joined by UNION ALL; `hint` follows the table name. Without trailing semicolon.
 */
export function mergeUpsert(
  d: SqlDialect,
  table: string[],
  columns: ImportColumn[],
  keys: string[],
  rows: CellValue[][],
  { source, hint }: { source: 'values' | 'dual'; hint?: string },
): string {
  const q = (name: string) => d.quoteIdent(name)
  const names = columns.map((c) => q(c.name)).join(', ')
  const rest = columns.filter((c) => !keys.includes(c.name)).map((c) => c.name)
  const values = (row: CellValue[]) => columns.map((c, i) => literal(d, row[i] ?? null, c.type))
  const select = (row: CellValue[]) =>
    `select ${values(row)
      .map((v, i) => `${v} as ${q(columns[i]!.name)}`)
      .join(', ')} from dual`
  const using =
    source === 'values'
      ? `(values ${rows.map((row) => `(${values(row).join(', ')})`).join(', ')}) source (${names})`
      : `(${rows.map(select).join(' union all ')}) source`
  return [
    `merge into ${qualified(d, table)}${hint ? ` ${hint}` : ''} target`,
    `using ${using}`,
    `on (${keys.map((k) => `target.${q(k)} = source.${q(k)}`).join(' and ')})`,
    ...(rest.length
      ? [`when matched then update set ${rest.map((c) => `target.${q(c)} = source.${q(c)}`).join(', ')}`]
      : []),
    `when not matched then insert (${names}) values (${columns.map((c) => `source.${q(c.name)}`).join(', ')})`,
  ].join('\n')
}
