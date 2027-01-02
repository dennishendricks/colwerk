// PostgreSQL's SQL: dollar quoting, `E'…'` strings and `on conflict` upserts.
import { qualified, type SqlDialect, standard } from '../../core/engine/dialect.ts'

export const postgresSql: SqlDialect = {
  ...standard,
  id: 'postgres',
  caseSensitiveNames: true,
  split: {
    countParens: true,
    nestedComments: true,
    escapeStrings: true,
    dollarQuotes: true,
    // `begin atomic … end` (SQL-standard body); bodies in dollar quotes are masked.
    routine: /^create\s+(or\s+replace\s+)?(function|procedure)\b/,
  },
  // They run SQL given as a string.
  hidesColumns: /\b((query|table|schema|database|cursor)_to_xml\w*|dblink\w*) \(/,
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
  planCheck: { dml: true },
  tableSample: (percent) => `tablesample system (${percent})`,
  gatherStats(schema, table) {
    return `analyze ${qualified(this, [schema, table])}`
  },
  lint: { checkNames: true, systemTablePrefix: 'pg_' },
}
