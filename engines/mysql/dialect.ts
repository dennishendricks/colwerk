// MySQL's and MariaDB's SQL: backslash escapes, backticks, `DELIMITER` scripts and `on duplicate key` upserts.
import {
  boundedDecimal,
  type Canonical,
  explainLines,
  insertRows,
  qualified,
  type SqlDialect,
  standard,
  utcText,
} from '../../core/engine/dialect.ts'
import { mysqlScans } from '../../core/analysis/plan-check.ts'
import { referencedTables } from '../../core/sql/tables.ts'
import { AppError, type Session } from '../../core/types/index.ts'
import { toHex } from '../../core/values/model.ts'
import { mysqlStats } from './stats.ts'

// The session runs in UTC and MySQL rejects the T/Z form for DATETIME.
const ISO_TIMESTAMP = /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d:\d\d(?:\.\d+)?)Z?$/

export const mysqlSql: SqlDialect = {
  ...standard,
  id: 'mysql',
  split: {
    backslashEscapes: true,
    hashComments: true,
    executableComments: true,
    dashCommentNeedsSpace: true,
    backticks: 'plain',
    doubleQuotedStrings: true,
    delimiterDirective: true,
    routine: /^create\s+(or\s+replace\s+)?(definer\s*=\s*\S+\s+)?(aggregate\s+)?(procedure|function|trigger|event)\b/,
  },
  quoteIdent: (name) => `\`${name.replaceAll('`', '``')}\``,
  // Generated SQL also runs outside Colwerk's sessions (exports), where NO_BACKSLASH_ESCAPES may be on: a string with a
  // backslash is written as hex with a character set introducer, which reads the same in both modes.
  stringLiteral: (value) =>
    value.includes('\\')
      ? `_utf8mb4 X'${toHex(new TextEncoder().encode(value)).slice(2)}'`
      : `'${value.replaceAll("'", "''")}'`,
  // Colwerk's MySQL sessions run with time_zone '+00:00'; TIMESTAMP values arrive with `Z`.
  timestampLiteral(value) {
    return this.stringLiteral(utcText(value))
  },
  editText: (text) => text.replace(ISO_TIMESTAMP, '$1 $2'),
  transaction: { begin: 'start transaction', commit: 'commit', rollback: 'rollback' },
  transactionalDdl: false,
  readOnlyGuard: 'start transaction read only',
  sourceType(_name, t): Canonical | undefined {
    if (/^float(\(\d+\))?$/.test(t)) return { kind: 'real' }
    if (/^timestamp(\(\d+\))?$/.test(t)) return { kind: 'timestamptz' }
  },
  types: {
    boolean: 'boolean',
    smallint: 'smallint',
    integer: 'int',
    bigint: 'bigint',
    real: 'float',
    double: 'double',
    date: 'date',
    time: 'time(6)',
    timestamp: 'datetime(6)',
    timestamptz: 'timestamp(6)',
    uuid: 'char(36)',
    json: 'json',
    binary: 'longblob',
  },
  decimalType: boundedDecimal(65),
  textType(n, key) {
    if (n !== undefined && n <= 16383) return `varchar(${n})`
    return key ? 'varchar(255)' : 'longtext'
  },
  // RENAME TABLE renames views too; the schema of the new name is required.
  rename(schema, name, newName) {
    return `rename table ${qualified(this, [schema, name])} to ${qualified(this, [schema, newName])}`
  },
  upsert(table, columns, keys, rows) {
    const q = (name: string) => this.quoteIdent(name)
    const rest = columns.filter((c) => !keys.includes(c.name)).map((c) => c.name)
    const update = rest.length ? rest.map((c) => `${q(c)} = values(${q(c)})`) : [`${q(keys[0]!)} = ${q(keys[0]!)}`]
    return `${insertRows(this, table, columns, rows)}\non duplicate key update ${update.join(', ')}`
  },
  updateToDefault: true,
  insertDefaults: '() values ()',
  explain: async (ctx) => {
    // One JSON document.
    const plan = await explainLines(ctx, ctx.analyze ? 'analyze format=json' : 'explain format=json')
    return { plan: JSON.stringify(JSON.parse(plan), null, 2), format: 'mysql' }
  },
  planCheck: {
    async scans(ctx) {
      const set = (await ctx.run(`explain format=json ${ctx.statement}`)).resultSets[0]
      return set ? mysqlScans(set.rows[0]![0]!) : []
    },
    dml: true,
  },
  checkDryRun: checkTransactional,
  columnStats: mysqlStats,
  gatherStats(schema, table) {
    return `analyze table ${qualified(this, [schema, table])} update histogram on <columns>`
  },
  lint: { checkNames: true },
}

/** Refuses tables whose engine cannot roll back (a NULL engine is a view). */
async function checkTransactional(s: Session, statement: string) {
  const lit = (v: string) => mysqlSql.stringLiteral(v)
  for (const { schema, name } of referencedTables(statement, 'mysql')) {
    const result = await s.execute(
      `select engine from information_schema.tables where table_schema = ${schema ? lit(schema) : 'database()'} and table_name = ${lit(name)}`,
      { rowLimit: 1 },
    )
    const row = result.resultSets[0]?.rows[0]
    if (!row) continue
    const engine = String(row[0] ?? 'VIEW')
    if (engine.toLowerCase() !== 'innodb') {
      throw new AppError(
        'dryRunNonTransactional',
        `${name} uses the ${engine} engine, which cannot roll back changes.`,
        {
          params: { table: name, engine },
        },
      )
    }
  }
}
