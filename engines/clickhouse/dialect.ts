// ClickHouse's SQL: case-sensitive types (`Nullable(Int32)`), MergeTree tables, no transactions and no upserts.
import {
  boundedDecimal,
  type Canonical,
  explainLines,
  qualified,
  type SqlDialect,
  standard,
} from '../../core/engine/dialect.ts'
import type { QueryParam } from '../../core/sql/params.ts'
import { clickhouseScans } from '../../core/analysis/plan-check.ts'

const HUGE: Canonical = { kind: 'decimal', precision: 38, scale: 0 }

const clickhouseParamType = ({ type, value }: QueryParam) =>
  ({
    text: 'String',
    number: /^\s*-?\d+\s*$/.test(value ?? '') ? 'Int64' : 'Float64',
    boolean: 'Bool',
    date: 'Date32',
    timestamp: 'DateTime64(6)',
  })[type]

export const clickhouseSql: SqlDialect = {
  ...standard,
  id: 'clickhouse',
  split: {
    backslashEscapes: true,
    hashComments: true,
    nestedComments: true,
    dollarQuotes: true,
    backticks: 'escaped',
  },
  quoteIdent: (name) => `"${name.replace(/[\\"]/g, '\\$&')}"`,
  stringLiteral: (value) => `'${value.replace(/[\\']/g, '\\$&')}'`,
  binaryLiteral: (hex) => `unhex('${hex}')`,
  // Parses the ISO form with its zone itself.
  timestampLiteral(value, digits) {
    return `parseDateTime64BestEffort(${this.stringLiteral(value)}, ${Math.min(digits, 9)})`
  },
  // Query parameters carry their type; bound values may be NULL (the driver sends them as `\N`).
  param: (n, bound) => (bound ? `{p${n}:Nullable(${clickhouseParamType(bound)})}` : `{p${n}:String}`),
  transaction: undefined,
  transactionalDdl: false,
  // `readonly = 2` refuses writes for the rest of the session but still accepts the settings Colwerk sends with
  // every request.
  readOnlyGuard: 'set readonly = 2',
  sourceType(t): Canonical | undefined {
    if (/^U?Int(?:8|16)$/.test(t)) return { kind: 'smallint' }
    if (t === 'Int32') return { kind: 'integer' }
    if (t === 'UInt32' || t === 'Int64') return { kind: 'bigint' }
    if (/^U?Int(?:64|128|256)$/.test(t)) return HUGE
    if (t === 'Float32') return { kind: 'real' }
    if (t === 'Float64') return { kind: 'double' }
    const decimal = t.match(/^Decimal(?:\d+)?\((\d+)\s*,\s*(\d+)\)$/)
    if (decimal) return { kind: 'decimal', precision: Number(decimal[1]), scale: Number(decimal[2]) }
    if (t === 'Bool') return { kind: 'boolean' }
    if (t === 'Date' || t === 'Date32') return { kind: 'date' }
    if (t.startsWith('DateTime')) return { kind: 'timestamptz' }
    if (t === 'UUID') return { kind: 'uuid' }
    if (t === 'String') return { kind: 'text' }
    const fixed = t.match(/^FixedString\((\d+)\)$/)
    if (fixed) return { kind: 'text', length: Number(fixed[1]) }
    if (/^(?:Array|Tuple|Map)\(/.test(t)) return { kind: 'json' }
  },
  types: {
    boolean: 'Bool',
    smallint: 'Int16',
    integer: 'Int32',
    bigint: 'Int64',
    real: 'Float32',
    double: 'Float64',
    date: 'Date32',
    time: 'String',
    timestamp: 'DateTime64(6)',
    timestamptz: "DateTime64(6, 'UTC')",
    uuid: 'UUID',
    json: 'String',
    binary: 'String',
  },
  decimalType: boundedDecimal(76, 'Decimal'),
  textType: () => 'String',
  // Columns outside the key are nullable; the key orders the MergeTree table.
  createTable(table, columns) {
    const lines = columns.map((c) => {
      const type = !c.key && !/^nullable\(/i.test(c.type) ? `Nullable(${c.type})` : c.type
      return `  ${this.quoteIdent(c.name)} ${type}${c.key ? ' not null' : ''}`
    })
    const keys = columns
      .filter((c) => c.key)
      .map((c) => this.quoteIdent(c.name))
      .join(', ')
    return `create table ${table} (\n${lines.join(',\n')}\n)\nengine = MergeTree\norder by ${keys ? `(${keys})` : 'tuple()'}`
  },
  // Materialized views are dropped as views.
  drop: (table, kind) => `drop ${kind === 'table' ? 'table' : 'view'} ${table}`,
  // RENAME TABLE renames views too; the schema of the new name is required.
  rename(schema, name, newName) {
    return `rename table ${qualified(this, [schema, name])} to ${qualified(this, [schema, newName])}`
  },
  upsert: undefined,
  explain: async (ctx) => ({ plan: await explainLines(ctx, 'explain indexes = 1') }),
  analyze: false,
  planCheck: {
    async scans(ctx) {
      const set = (await ctx.run(`explain estimate ${ctx.statement}`)).resultSets[0]
      return set ? clickhouseScans(set) : []
    },
    // `explain estimate` takes queries only.
    dml: false,
  },
  // Table functions and dynamic schemas: unknown names are no mistakes.
  lint: { checkNames: false },
}
