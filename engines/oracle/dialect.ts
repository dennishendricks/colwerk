// Oracle's SQL and PL/SQL: `/` lines end blocks, `q'[…]'` strings, `number` types, MERGE upserts and DBMS_XPLAN plans.
import { type Canonical, literal, qualified, type SqlDialect, standard } from '../../core/engine/dialect.ts'
import type { QueryResult } from '../../core/types/index.ts'
import { oracleStats } from './stats.ts'

const lines = (r: QueryResult) => r.resultSets.flatMap((set) => set.rows.map((row) => String(row[0] ?? '')))

export const oracleSql: SqlDialect = {
  ...standard,
  id: 'oracle',
  split: {
    alternativeQuotes: true,
    slashLines: true,
    // PL/SQL: blocks and units end at a `/` line only (SQL*Plus).
    routine:
      /^(declare|begin)\b|^create\s+(or\s+replace\s+)?((editionable|noneditionable)\s+)?(procedure|function|package|trigger|type)\b/,
    routineToBatchEnd: true,
  },
  // No boolean literals in SQL before 23ai; booleans are stored as number(1).
  booleanLiteral: (value) => (value ? '1' : '0'),
  binaryLiteral: (hex) => `hextoraw('${hex}')`,
  // ANSI timestamp literals, with the zone after a blank.
  timestampLiteral(value) {
    const [, base = '', zone] = value.match(/^(.*?)(Z|[+-]\d{2}:\d{2})?$/) ?? []
    return `timestamp ${this.stringLiteral(`${base.replace('T', ' ')}${zone ? ` ${zone === 'Z' ? '+00:00' : zone}` : ''}`)}`
  },
  // One row per INSERT before 23ai.
  maxInsertRows: 1,
  // Strings convert to dates by the session's NLS format: bound dates and timestamps name theirs.
  param: (n, bound) =>
    bound?.type === 'date'
      ? `to_date(:p${n}, 'YYYY-MM-DD')`
      : bound?.type === 'timestamp'
        ? `to_timestamp(:p${n}, 'YYYY-MM-DD HH24:MI:SS.FF')`
        : `:p${n}`,
  // No LIMIT: the row limiting clause of 12c.
  selectFirst: (columns, from, n) => `select ${columns} from ${from} fetch first ${n} rows only;`,
  // No BEGIN: `set transaction` starts one, and the driver stops committing after every statement until COMMIT or
  // ROLLBACK.
  transaction: { begin: 'set transaction read write', commit: 'commit', rollback: 'rollback' },
  transactionalDdl: false,
  // Writes are refused inside a read-only transaction.
  readOnlyGuard: 'set transaction read only',
  ping: 'select 1 from dual',
  // Names other dialects use differently: `date` has a time, `number` is decimal.
  sourceType(_name, t): Canonical | undefined {
    if (t === 'date') return { kind: 'timestamp' }
    const number = t.match(/^number(?:\((\d+)(?:,\s*(-?\d+))?\))?$/)
    if (number) {
      if (!number[1]) return { kind: 'decimal' }
      return { kind: 'decimal', precision: Number(number[1]), scale: Math.max(0, Number(number[2] ?? 0)) }
    }
    if (t === 'binary_float') return { kind: 'real' }
    if (t === 'binary_double' || /^float(\(\d+\))?$/.test(t)) return { kind: 'double' }
    if (/^(?:long )?raw(\(\d+\))?$/.test(t)) return { kind: 'binary' }
    const text = t.match(/^n?varchar2\((\d+)(?: (?:byte|char))?\)$/)
    if (text) return { kind: 'text', length: Number(text[1]) }
  },
  types: {
    boolean: 'number(1)',
    smallint: 'number(5)',
    integer: 'number(10)',
    bigint: 'number(19)',
    real: 'binary_float',
    double: 'binary_double',
    date: 'date',
    time: 'varchar2(18)',
    timestamp: 'timestamp',
    timestamptz: 'timestamp with time zone',
    uuid: 'varchar2(36)',
    json: 'clob',
    binary: 'blob',
  },
  decimalType(c) {
    if (c.precision === undefined) return 'number'
    const precision = Math.min(c.precision, 38)
    return `number(${precision},${Math.min(c.scale ?? 0, precision)})`
  },
  textType(n, key) {
    if (key) return `varchar2(${Math.min(n ?? 255, 4000)} char)`
    return n !== undefined && n <= 4000 ? `varchar2(${n} char)` : 'clob'
  },
  // Views have no ALTER … RENAME: RENAME works only on objects of the user's own schema.
  rename(schema, name, newName, kind) {
    return kind === 'table'
      ? `alter table ${qualified(this, [schema, name])} rename to ${this.quoteIdent(newName)}`
      : `rename ${this.quoteIdent(name)} to ${this.quoteIdent(newName)}`
  },
  upsert(table, columns, keys, rows) {
    const q = (name: string) => this.quoteIdent(name)
    const rest = columns.filter((c) => !keys.includes(c.name)).map((c) => c.name)
    const select = rows
      .map(
        (row) =>
          `select ${columns.map((c, i) => `${literal(this, row[i] ?? null, c.type)} as ${q(c.name)}`).join(', ')} from dual`,
      )
      .join(' union all ')
    return [
      `merge into ${qualified(this, table)} target`,
      `using (${select}) source`,
      `on (${keys.map((k) => `target.${q(k)} = source.${q(k)}`).join(' and ')})`,
      ...(rest.length
        ? [`when matched then update set ${rest.map((c) => `target.${q(c)} = source.${q(c)}`).join(', ')}`]
        : []),
      `when not matched then insert (${columns.map((c) => q(c.name)).join(', ')}) values (${columns.map((c) => `source.${q(c.name)}`).join(', ')})`,
    ].join('\n')
  },
  /**
   * The plan goes into PLAN_TABLE and is formatted by DBMS_XPLAN; with `analyze`, the statement runs with row
   * statistics and DBMS_XPLAN reads the actual plan from the cursor cache, which needs SELECT on the V$ views.
   */
  async explain({ session: s, statement, analyze, run }) {
    if (analyze) {
      await run('alter session set statistics_level = all')
      try {
        await run(statement)
        const plan = lines(await run(`select * from table(dbms_xplan.display_cursor(null, null, 'ALLSTATS LAST'))`))
        return { plan: plan.join('\n') }
      } finally {
        await s.execute('alter session set statistics_level = typical', { rowLimit: 1 }).catch(() => {})
      }
    }
    const id = `colwerk_${crypto.randomUUID().slice(0, 8)}`
    await run(`explain plan set statement_id = '${id}' for ${statement}`)
    try {
      return { plan: lines(await run(`select * from table(dbms_xplan.display(null, '${id}', 'TYPICAL'))`)).join('\n') }
    } finally {
      await s.execute(`delete from plan_table where statement_id = '${id}'`, { rowLimit: 1 }).catch(() => {})
    }
  },
  columnStats: oracleStats,
  tableSample: (percent) => `sample block (${percent})`,
  gatherStats(schema, table) {
    return `begin dbms_stats.gather_table_stats(${this.stringLiteral(schema)}, ${this.stringLiteral(table)}); end;`
  },
  lint: { checkNames: false },
}
