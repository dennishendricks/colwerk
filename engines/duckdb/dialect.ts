// DuckDB's SQL, close to PostgreSQL's; also the SQL of the lakehouses (engines/lakehouse).
import { boundedDecimal, explainLines, type SqlDialect, standard } from '../../core/engine/dialect.ts'

export const duckdbSql: SqlDialect = {
  ...standard,
  id: 'duckdb',
  split: {
    countParens: true,
    nestedComments: true,
    escapeStrings: true,
    dollarQuotes: true,
    // `unpivot … into name … value …` only names output columns.
    readOnlyNoise: /\binto\s+name\b/g,
  },
  // Unquoted names are folded to lower case.
  plainIdent: /^[a-z_][a-z0-9_$]*$/,
  binaryLiteral: (hex) => `unhex('${hex}')`,
  param: (n) => `$${n}`,
  readOnlyGuard: 'begin transaction',
  types: {
    boolean: 'boolean',
    smallint: 'smallint',
    integer: 'integer',
    bigint: 'bigint',
    real: 'real',
    double: 'double',
    date: 'date',
    time: 'time',
    timestamp: 'timestamp',
    timestamptz: 'timestamptz',
    uuid: 'uuid',
    json: 'json',
    binary: 'blob',
  },
  decimalType: boundedDecimal(38),
  textType: () => 'varchar',
  explain: async (ctx) => ({ plan: await explainLines(ctx, ctx.analyze ? 'explain analyze' : 'explain') }),
  // As a subquery, so CTEs and ORDER BY work too; a trailing semicolon would end it early.
  summarize: (query) => `summarize select * from (${query.trim().replace(/;$/, '')})`,
  tableSample: (percent) => `tablesample ${percent}%`,
  lint: { checkNames: false },
}
