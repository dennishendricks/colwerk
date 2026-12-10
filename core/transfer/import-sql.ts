// SQL of data imports per target dialect: column types translated from the source, CREATE TABLE, the load
// strategies and transactions. Pure, so the wizard shows the same DDL the server runs. The dialects
// (engines/<name>/dialect.ts) define their types, upserts and transactions.
import { type SplitDialect, sqlDialects } from '../../engines/index.ts'
import type { Canonical } from '../engine/dialect.ts'
import { AppError, type CellValue } from '../types/index.ts'
import { qualifiedName, quoteIdent, sqlLiteral } from '../sql/literals.ts'

export type { Canonical }
export type ImportStrategy = 'append' | 'truncate' | 'upsert'
export interface TargetColumn {
  name: string
  type: string
}

const WRAPPER = /^(?:nullable|lowcardinality)\((.*)\)$/i
const HUGE: Canonical = { kind: 'decimal', precision: 38, scale: 0 }

/** The dialect-independent type of a column type as the `source` dialect's driver reports it. */
export function canonicalType(type: string, source: SplitDialect): Canonical {
  let name = type.trim()
  for (let m = name.match(WRAPPER); m; m = name.match(WRAPPER)) name = m[1]!
  const t = name.toLowerCase()
  const own = sqlDialects[source].sourceType?.(name, t)
  if (own) return own
  const w = '(?:\\(\\d+\\))?'
  const is = (pattern: string) => new RegExp(`^(?:${pattern})${w}$`).test(t)
  if (t === 'tinyint(1)' || is('bool|boolean|bit')) return { kind: 'boolean' }
  if (/\[\]|struct\(|map\(|list|union\(/.test(t) || t === 'json' || t === 'jsonb') return { kind: 'json' }
  if (is('tinyint|smallint|int2|tiny|short|utinyint')) return { kind: 'smallint' }
  if (is('int|integer|int4|int24|mediumint|long|year|usmallint')) return { kind: 'integer' }
  if (is('bigint|longlong|uinteger|int8')) return { kind: 'bigint' }
  if (is('hugeint|uhugeint|ubigint')) return HUGE
  const decimal = t.match(/^(?:decimal|smalldecimal|numeric|newdecimal)(?:\((\d+)(?:,\s*(\d+))?\))?$/)
  if (decimal) {
    return {
      kind: 'decimal',
      precision: decimal[1] ? Number(decimal[1]) : undefined,
      scale: decimal[2] ? Number(decimal[2]) : decimal[1] ? 0 : undefined,
    }
  }
  if (is('money|smallmoney')) return { kind: 'decimal', precision: 19, scale: 4 }
  if (is('real|float4')) return { kind: 'real' }
  if (is('float|double|double precision|float8')) return { kind: 'double' }
  if (is('date|newdate')) return { kind: 'date' }
  if (is('seconddate')) return { kind: 'timestamp' }
  if (/^(?:timestamptz|datetimeoffset|timestamp(?:\(\d+\))? with time zone)/.test(t)) return { kind: 'timestamptz' }
  if (is('timestamp')) return { kind: 'timestamp' }
  if (/^(?:timestamp.*without time zone|timestamp_(?:s|ms|ns)|datetime2?|smalldatetime)/.test(t)) {
    return { kind: 'timestamp' }
  }
  if (/^time(?!stamp)/.test(t)) return { kind: 'time' }
  if (is('uuid|uniqueidentifier')) return { kind: 'uuid' }
  if (/^(?:bytea|blob|tinyblob|mediumblob|longblob|binary|varbinary|image)(?:\(.*\))?$/.test(t)) {
    return { kind: 'binary' }
  }
  const text = t.match(/^(?:(?:var)?char|character varying|nvarchar|nchar|bpchar|character)\((\d+)\)$/)
  if (text) return { kind: 'text', length: Number(text[1]) }
  return { kind: 'text' }
}

/** Type name of `c` in the `target` dialect; `key`: the column is part of the primary key. */
export function renderType(c: Canonical, target: SplitDialect, key = false): string {
  const d = sqlDialects[target]
  if (c.kind === 'decimal') return d.decimalType(c)
  if (c.kind === 'text') return d.textType(c.length, key)
  return d.types[c.kind]
}

/** Type in the `target` dialect for a column of `type` in the `source` dialect. */
export const targetType = (type: string, source: SplitDialect, target: SplitDialect, key = false) =>
  renderType(canonicalType(type, source), target, key)

export function createTableSql(
  dialect: SplitDialect,
  schema: string,
  table: string,
  columns: (TargetColumn & { key: boolean })[],
): string {
  const d = sqlDialects[dialect]
  const name = qualifiedName(dialect, [schema, table])
  if (d.createTable) return d.createTable(name, columns)
  const lines = columns.map((c) => `  ${quoteIdent(dialect, c.name)} ${c.type}${c.key ? ' not null' : ''}`)
  const keys = columns
    .filter((c) => c.key)
    .map((c) => quoteIdent(dialect, c.name))
    .join(', ')
  if (keys) lines.push(`  primary key (${keys})`)
  return `create table ${name} (\n${lines.join(',\n')}\n)`
}

export const truncateSql = (dialect: SplitDialect, table: string[]) =>
  sqlDialects[dialect].truncate(qualifiedName(dialect, table))

/** Undefined: no transactions (ClickHouse). */
export const beginSql = (dialect: SplitDialect) => sqlDialects[dialect].transaction?.begin
export const commitSql = (dialect: SplitDialect) => sqlDialects[dialect].transaction?.commit ?? 'commit'
export const rollbackSql = (dialect: SplitDialect) => sqlDialects[dialect].transaction?.rollback ?? 'rollback'

/** Number of rows of `table` whose key matches one of `rows` (the key values per row); undefined: no row to look for. */
export function existingKeysSql(
  dialect: SplitDialect,
  table: string[],
  keys: TargetColumn[],
  rows: CellValue[][],
): string | undefined {
  const conditions = rows
    .filter((row) => row.every((v) => v !== null))
    .map(
      (row) =>
        `(${keys.map((k, i) => `${quoteIdent(dialect, k.name)} = ${sqlLiteral(dialect, row[i]!, k.type)}`).join(' and ')})`,
    )
  if (!conditions.length) return undefined
  return `select count(*) from ${qualifiedName(dialect, table)} where ${conditions.join(' or ')}`
}

/** One statement writing `rows` (values in the order of `columns`) and updating those whose `keys` exist. */
export function upsertSql(
  dialect: SplitDialect,
  table: string[],
  columns: TargetColumn[],
  keys: string[],
  rows: CellValue[][],
): string {
  const d = sqlDialects[dialect]
  if (!d.upsert) throw new AppError('upsertUnsupported', 'This database does not support upserts.')
  return d.upsert(table, columns, keys, rows)
}

/** Strategies the target dialect offers; a new table is only appended to. */
export function strategies(dialect: SplitDialect, newTable: boolean): ImportStrategy[] {
  if (newTable) return ['append']
  return sqlDialects[dialect].upsert ? ['append', 'truncate', 'upsert'] : ['append', 'truncate']
}
