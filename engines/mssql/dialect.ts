// Transact-SQL of SQL Server: `GO` batches, brackets, `N'…'` strings and MERGE upserts.
import { boundedDecimal, mergeUpsert, qualified, type SqlDialect, standard } from '../../core/engine/dialect.ts'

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
    // Reserved words; SEND, RECEIVE and the other Service Broker words only where their syntax follows.
    writePhrases:
      /(?<![@#$.\w])(writetext|updatetext|checkpoint|setuser|revert)(?![@#$\w])|\bsend\s+on\s+conversation\s*\(?\s*[@_]|(?<![@#$.\w])receive\s+(top\s*\(|\*|@\w+\s*=|(conversation_\w+|message_\w+|service_\w+|queuing_order|priority|status|validation|__+)(?!\w)|(?!(from|in|is|as|and|or|not|like|between|when|then)\b)\w+\s*\()|\bget\s+conversation\s+group\b|\bbegin\s+(dialog|conversation)\b|\b(end|move)\s+conversation\s+[@_]|\badd\s+(counter\s+signature|signature|sensitivity\s+classification)\b/,
  },
  hidesColumns: /\b(openquery|openrowset) \(/,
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
  // MERGE must end with a semicolon.
  upsert(table, columns, keys, rows) {
    return `${mergeUpsert(this, table, columns, keys, rows, { source: 'values', hint: 'with (holdlock)' })};`
  },
  booleanType: /^(bool(ean)?|bit)$/i,
  // `timestamp` is the row version, written by the server.
  readOnlyType: /^timestamp$/i,
  updateToDefault: true,
  planCheck: { dml: true },
  tableSample: (percent) => `tablesample (${percent} percent)`,
  lint: { checkNames: true, systemTablePrefix: 'sys' },
}
