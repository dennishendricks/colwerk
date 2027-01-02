// SAP HANA's SQL: one row per INSERT and UPSERT … WITH PRIMARY KEY.
import { boundedDecimal, insertRows, qualified, type SqlDialect, standard, utcText } from '../../core/engine/dialect.ts'

export const hanaSql: SqlDialect = {
  ...standard,
  id: 'hana',
  caseSensitiveNames: true,
  split: {
    routine: /^do\b|^create\s+(or\s+replace\s+)?(procedure|function|trigger)\b/,
    // Installs a license or changes a certificate store.
    writePhrases: /^set\s+(system\s+license|pse)\b/,
  },
  // No zoned type: UTC without zone.
  timestampLiteral(value) {
    return this.stringLiteral(utcText(value))
  },
  maxInsertRows: 1,
  // No BEGIN: `set transaction` starts one, and the driver stops committing after every statement until COMMIT or
  // ROLLBACK.
  transaction: { begin: 'set transaction read write', commit: 'commit', rollback: 'rollback' },
  transactionalDdl: false,
  // Writes are refused inside a read-only transaction.
  readOnlyGuard: 'set transaction read only',
  ping: 'select 1 from dummy',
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
    timestamptz: 'timestamp',
    uuid: 'nvarchar(36)',
    json: 'nclob',
    binary: 'blob',
  },
  decimalType: boundedDecimal(38),
  textType(n, key) {
    if (key) return `nvarchar(${Math.min(n ?? 255, 5000)})`
    return n !== undefined && n <= 5000 ? `nvarchar(${n})` : 'nclob'
  },
  // One row per statement (maxInsertRows); WITH PRIMARY KEY updates the row with the same key.
  rename(schema, name, newName) {
    return `rename table ${qualified(this, [schema, name])} to ${this.quoteIdent(newName)}`
  },
  upsert(table, columns, _keys, rows) {
    return `${insertRows(this, table, columns, rows).replace(/^insert into/, 'upsert')}\nwith primary key`
  },
  analyze: false,
  tableSample: (percent) => `tablesample system (${percent})`,
  lint: { checkNames: false },
}
