// Transact-SQL of SQL Server: `GO` batches, brackets, `N'…'` strings and MERGE upserts.
import { boundedDecimal, literal, qualified, type SqlDialect, standard } from '../../core/engine/dialect.ts'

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
  planCheck: { dml: true },
  tableSample: (percent) => `tablesample (${percent} percent)`,
  lint: { checkNames: true, systemTablePrefix: 'sys' },
}
