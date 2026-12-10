// SAP HANA's SQL: one row per INSERT, UPSERT … WITH PRIMARY KEY and the plan from EXPLAIN_PLAN_TABLE.
import { boundedDecimal, insertRows, qualified, type SqlDialect, standard, utcText } from '../../core/engine/dialect.ts'
import { hanaStats } from './stats.ts'

export const hanaSql: SqlDialect = {
  ...standard,
  id: 'hana',
  split: {
    routine: /^do\b|^create\s+(or\s+replace\s+)?(procedure|function|trigger)\b/,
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
  // The plan goes into EXPLAIN_PLAN_TABLE, indented by level here; the rows are deleted afterwards.
  async explain({ session: s, statement, run }) {
    const id = `colwerk_${crypto.randomUUID().slice(0, 8)}`
    await run(`explain plan set statement_name = '${id}' for ${statement}`)
    try {
      const result = await run(
        `select level, operator_name, operator_details, schema_name, table_name, output_size, subtree_cost
       from explain_plan_table where statement_name = '${id}' order by operator_id`,
      )
      const plan = (result.resultSets[0]?.rows ?? [])
        .map(([level, name, details, schema, tableName, rows, cost]) => {
          const target = tableName ? ` ${schema ? `${String(schema)}.` : ''}${String(tableName)}` : ''
          const info = details ? ` (${String(details).replace(/\s+/g, ' ')})` : ''
          return `${'  '.repeat(Math.max(0, Number(level) - 1))}${String(name)}${target}${info}  rows=${String(rows)} cost=${String(cost)}`
        })
        .join('\n')
      return { plan }
    } finally {
      await s.execute(`delete from explain_plan_table where statement_name = '${id}'`, { rowLimit: 1 }).catch(() => {})
    }
  },
  analyze: false,
  columnStats: hanaStats,
  tableSample: (percent) => `tablesample system (${percent})`,
  lint: { checkNames: false },
}
