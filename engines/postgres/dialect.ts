// PostgreSQL's SQL: dollar quoting, `E'…'` strings, `on conflict` upserts and JSON plans.
import { qualified, type SqlDialect, standard } from '../../core/engine/dialect.ts'
import { postgresScans } from '../../core/analysis/plan-check.ts'
import { postgresStats } from './stats.ts'

export const postgresSql: SqlDialect = {
  ...standard,
  id: 'postgres',
  split: {
    countParens: true,
    nestedComments: true,
    escapeStrings: true,
    dollarQuotes: true,
    // `begin atomic … end` (SQL-standard body); bodies in dollar quotes are masked.
    routine: /^create\s+(or\s+replace\s+)?(function|procedure)\b/,
  },
  // Unquoted names are folded to lower case.
  plainIdent: /^[a-z_][a-z0-9_$]*$/,
  binaryLiteral: (hex) => `'\\x${hex}'::bytea`,
  param: (n) => `$${n}`,
  transaction: { begin: 'begin', commit: 'commit', rollback: 'rollback' },
  readOnlyGuard: 'begin read only',
  types: {
    boolean: 'boolean',
    smallint: 'smallint',
    integer: 'integer',
    bigint: 'bigint',
    real: 'real',
    double: 'double precision',
    date: 'date',
    time: 'time',
    timestamp: 'timestamp',
    timestamptz: 'timestamptz',
    uuid: 'uuid',
    json: 'jsonb',
    binary: 'bytea',
  },
  decimalType: (c) =>
    c.precision === undefined ? 'numeric' : `numeric(${c.precision},${Math.min(c.scale ?? 0, c.precision)})`,
  textType: (n) => (n === undefined ? 'text' : `varchar(${n})`),
  updateToDefault: true,
  explain: async (ctx) => {
    const prefix = ctx.analyze ? 'explain (analyze, buffers, format json)' : 'explain (format json)'
    // One row with the plan as a json value, which the driver hands over parsed.
    const plan = (await ctx.run(`${prefix} ${ctx.statement}`)).resultSets[0]?.rows[0]?.[0]
    return { plan: typeof plan === 'string' ? plan : JSON.stringify(plan, null, 2), format: 'postgres' }
  },
  planCheck: {
    async scans(ctx) {
      const set = (await ctx.run(`explain (format json, verbose) ${ctx.statement}`)).resultSets[0]
      return set ? postgresScans(set.rows[0]![0]!) : []
    },
    dml: true,
  },
  columnStats: postgresStats,
  tableSample: (percent) => `tablesample system (${percent})`,
  gatherStats(schema, table) {
    return `analyze ${qualified(this, [schema, table])}`
  },
  lint: { checkNames: true, systemTablePrefix: 'pg_' },
}
