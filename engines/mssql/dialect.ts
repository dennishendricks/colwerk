// Transact-SQL of SQL Server: `GO` batches, brackets, `N'…'` strings, MERGE upserts and Showplan XML.
import { boundedDecimal, literal, qualified, type SqlDialect, standard } from '../../core/engine/dialect.ts'
import { mssqlScans } from '../../core/analysis/plan-check.ts'
import { bindParams, type QueryParam, type QueryParams } from '../../core/sql/params.ts'
import { AppError, type QueryResult } from '../../core/types/index.ts'
import { mssqlStats } from './stats.ts'

const SHOWPLAN_COLUMN = 'Microsoft SQL Server 2005 XML Showplan'

/**
 * Under SHOWPLAN nothing sent through sp_executesql is compiled, so bound variables are declared without a value
 * instead: the plan is the one for an unknown value, as for a local variable.
 */
function declared(statement: string, params?: QueryParams): string {
  const bound = bindParams(statement, 'mssql', params)
  if (!bound.values.length) return statement
  const type = ({ type, value }: QueryParam) =>
    type === 'boolean'
      ? 'bit'
      : type !== 'number'
        ? 'nvarchar(max)'
        : /^\s*-?\d+\s*$/.test(value ?? '')
          ? 'bigint'
          : `decimal(38, ${(value ?? '').split('.')[1]?.trim().length ?? 0})`
  return `declare ${bound.values.map((v, i) => `@p${i + 1} ${type(v)}`).join(', ')};\n${bound.sql}`
}

export const mssqlSql: SqlDialect = {
  ...standard,
  id: 'mssql',
  split: {
    nestedComments: true,
    brackets: true,
    goBatches: true,
    optionalSemicolons: true,
    // Reserved words; a SELECT after `union`, `all`, `except` or `intersect` continues the query.
    statementKeywords:
      /^(select|insert|update|delete|merge|truncate|drop|create|alter|set|exec|execute|declare|waitfor|commit|rollback|begin|save|kill|grant|revoke|deny|backup|restore|use|print|dbcc|bulk|raiserror|throw|if|while|return|goto|shutdown|reconfigure|checkpoint|revert|setuser)$/,
    // The body runs to the end of the batch (`GO`).
    routine: /^(create(\s+or\s+alter)?|alter)\s+(proc|procedure|function|trigger|view)\b/,
    routineToBatchEnd: true,
    // Join and query hints (`inner merge join`, `option (merge union)`) only pick an algorithm.
    readOnlyNoise: /\bmerge\s+(join|union)\b/g,
  },
  quoteIdent: (name) => `[${name.replaceAll(']', ']]')}]`,
  // N'' for Unicode.
  stringLiteral: (value) => `N'${value.replaceAll("'", "''")}'`,
  booleanLiteral: (value) => (value ? '1' : '0'),
  binaryLiteral: (hex) => `0x${hex}`,
  // 1000 row constructors.
  maxInsertRows: 1000,
  param: (n) => `@p${n}`,
  selectFirst: (columns, from, n) => `select top ${n} ${columns} from ${from};`,
  transaction: { begin: 'begin transaction', commit: 'commit transaction', rollback: 'rollback transaction' },
  readOnlyGuard: 'set implicit_transactions on',
  types: {
    boolean: 'bit',
    smallint: 'smallint',
    integer: 'int',
    bigint: 'bigint',
    real: 'real',
    double: 'float',
    date: 'date',
    time: 'time',
    timestamp: 'datetime2',
    timestamptz: 'datetimeoffset',
    uuid: 'uniqueidentifier',
    json: 'nvarchar(max)',
    binary: 'varbinary(max)',
  },
  decimalType: boundedDecimal(38),
  textType(n, key) {
    if (key) return `nvarchar(${Math.min(n ?? 450, 450)})`
    return n !== undefined && n <= 4000 ? `nvarchar(${n})` : 'nvarchar(max)'
  },
  rename(schema, name, newName) {
    return `exec sp_rename ${this.stringLiteral(qualified(this, [schema, name]))}, ${this.stringLiteral(newName)}`
  },
  upsert(table, columns, keys, rows) {
    const q = (name: string) => this.quoteIdent(name)
    const rest = columns.filter((c) => !keys.includes(c.name)).map((c) => c.name)
    const values = rows.map((row) => `(${columns.map((c, i) => literal(this, row[i] ?? null, c.type)).join(', ')})`)
    const names = columns.map((c) => q(c.name)).join(', ')
    return [
      `merge into ${qualified(this, table)} with (holdlock) as target`,
      `using (values ${values.join(', ')}) as source (${names})`,
      `on ${keys.map((k) => `target.${q(k)} = source.${q(k)}`).join(' and ')}`,
      ...(rest.length
        ? [`when matched then update set ${rest.map((c) => `${q(c)} = source.${q(c)}`).join(', ')}`]
        : []),
      `when not matched then insert (${names}) values (${columns.map((c) => `source.${q(c.name)}`).join(', ')});`,
    ].join('\n')
  },
  booleanType: /^(bool(ean)?|bit)$/i,
  // `timestamp` is the row version, written by the server.
  readOnlyType: /^timestamp$/i,
  updateToDefault: true,
  async explain({ session: s, statement, analyze, run, dropSession, params }) {
    // SHOWPLAN_XML must be alone in its batch; while it is on, statements return plans instead of running, so a
    // session that cannot switch it off again is dropped. STATISTICS XML runs the statement and sends the actual
    // plan as a result set after its rows: as one batch of several statements the driver reads past the row
    // limit instead of cancelling, which would lose the plan.
    const option = analyze ? 'statistics xml' : 'showplan_xml'
    let result: QueryResult
    try {
      if (analyze) {
        result = await run(`set statistics xml on;\n${statement}\n;\nset statistics xml off`, 1)
      } else {
        await run('set showplan_xml on')
        result = await run(declared(statement, params))
      }
    } finally {
      await s.execute(`set ${option} off`, { rowLimit: 1 }).catch(dropSession)
    }
    const xml = result.resultSets.find((set) => set.columns[0]?.name === SHOWPLAN_COLUMN)?.rows[0]?.[0]
    if (typeof xml !== 'string') throw new AppError('planMissing', 'SQL Server returned no execution plan.')
    return { plan: xml, format: 'showplan' }
  },
  planCheck: {
    // SHOWPLAN must be alone in its batch; see `explain`.
    async scans({ session: s, statement, run, dropSession, params }) {
      try {
        await run('set showplan_all on')
        return (await run(declared(statement, params))).resultSets.flatMap(mssqlScans)
      } finally {
        await s.execute('set showplan_all off', { rowLimit: 1 }).catch(dropSession)
      }
    },
    dml: true,
  },
  columnStats: mssqlStats,
  tableSample: (percent) => `tablesample (${percent} percent)`,
  lint: { checkNames: true, systemTablePrefix: 'sys' },
}
