// SQLite's SQL: dynamic types, so imports create integer, real, text and blob columns.
import { explainLines, type SqlDialect, standard } from '../../core/engine/dialect.ts'

export const sqliteSql: SqlDialect = {
  ...standard,
  id: 'sqlite',
  split: {
    backticks: 'plain',
    brackets: true,
    routine: /^create\s+(temp\s+|temporary\s+)?trigger\b/,
  },
  booleanLiteral: (value) => (value ? '1' : '0'),
  // node:sqlite binds values by position to anonymous parameters only.
  param: (n, bound) => (bound ? '?' : `$${n}`),
  transaction: { begin: 'begin', commit: 'commit', rollback: 'rollback' },
  // The session's connection refuses writes.
  readOnlyGuard: 'pragma query_only = on',
  // SpatiaLite geometry columns (`geometry` itself is read-only everywhere): shown as WKT, stored as BLOBs.
  readOnlyType: /^(multi)?(point|linestring|polygon)|^geometrycollection/i,
  types: {
    boolean: 'integer',
    smallint: 'integer',
    integer: 'integer',
    bigint: 'integer',
    real: 'real',
    double: 'real',
    date: 'text',
    time: 'text',
    timestamp: 'text',
    timestamptz: 'text',
    uuid: 'text',
    json: 'text',
    binary: 'blob',
  },
  decimalType: () => 'numeric',
  textType: () => 'text',
  truncate: (table) => `delete from ${table}`,
  explain: async (ctx) => {
    // One row per step, indented below its parent step.
    const depth = new Map<unknown, number>()
    const plan = await explainLines(ctx, 'explain query plan', (r) => {
      depth.set(r[0], (depth.get(r[1]) ?? -1) + 1)
      return `${'  '.repeat(depth.get(r[0])!)}${r.at(-1)}`
    })
    return { plan }
  },
  analyze: false,
  lint: { checkNames: true, systemTablePrefix: 'sqlite_' },
}
