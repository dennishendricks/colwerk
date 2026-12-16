// SAP HANA through SAP's pure JavaScript client `hdb`

// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- hdb ships no types; they must stay ambient
/// <reference path="./hdb.d.ts" />
import { readFile } from 'node:fs/promises'
import hdb from 'hdb'
import type { Client, ColumnMetadata, Lob, ResultSet, Statement } from 'hdb'
import { wkbToText } from '../../core/values/geometry.ts'
import { groupForeignKeys, type ForeignKeyRow } from '../../core/drivers/foreign-keys.ts'
import { bindParams, jsValue, type QueryParams } from '../../core/sql/params.ts'
import { maskLiterals, splitStatements } from '../../core/sql/split.ts'
import {
  AppError,
  type CellValue,
  type ColumnInfo,
  type ConnectionConfig,
  DbError,
  type Driver,
  type ExecuteOptions,
  type IndexInfo,
  type IntrospectRequest,
  type IntrospectResult,
  isSchemaObjectRequest,
  type QueryResult,
  type ResultColumn,
  type ResultSet as ColwerkResultSet,
  type RowSink,
  type ServerSession,
  type Session,
  type SessionAction,
  type TableInfo,
  type TransactionState,
} from '../../core/types/index.ts'
import { normalizeValue, STREAM_BATCH } from '../../core/values/model.ts'
import { hanaSql } from './dialect.ts'

// Type codes of the HANA protocol (hdb's TypeCode).
const TYPE_NAMES: Record<number, string> = {
  1: 'TINYINT',
  2: 'SMALLINT',
  3: 'INTEGER',
  4: 'BIGINT',
  5: 'DECIMAL',
  6: 'REAL',
  7: 'DOUBLE',
  8: 'CHAR',
  9: 'VARCHAR',
  10: 'NCHAR',
  11: 'NVARCHAR',
  12: 'BINARY',
  13: 'VARBINARY',
  14: 'DATE',
  15: 'TIME',
  16: 'TIMESTAMP',
  25: 'CLOB',
  26: 'NCLOB',
  27: 'BLOB',
  28: 'BOOLEAN',
  29: 'STRING',
  30: 'NSTRING',
  33: 'BSTRING',
  47: 'SMALLDECIMAL',
  51: 'TEXT',
  52: 'SHORTTEXT',
  55: 'ALPHANUM',
  61: 'TIMESTAMP',
  62: 'SECONDDATE',
  63: 'DATE',
  64: 'TIME',
  74: 'ST_GEOMETRY',
  75: 'ST_POINT',
  76: 'DECIMAL',
  81: 'DECIMAL',
  82: 'DECIMAL',
  96: 'REAL_VECTOR',
}
const TEMPORAL = new Set(['DATE', 'TIME', 'TIMESTAMP', 'SECONDDATE'])
const TEXT_LOB = new Set(['CLOB', 'NCLOB', 'TEXT', 'BINTEXT'])
const EXACT = new Set(['BIGINT', 'DECIMAL', 'SMALLDECIMAL'])
const GEOMETRY = new Set(['ST_GEOMETRY', 'ST_POINT'])

const CANCELLED = 139

// hdb has no timeout for the TCP connect and the login, unlike the other drivers.
const CONNECT_TIMEOUT_MS = 10_000

const typeName = (m: ColumnMetadata) => TYPE_NAMES[m.dataType] ?? String(m.dataType)

/** hdb sends text in CESU-8 (UTF-8 with surrogate pairs encoded one by one). */
const cesu8 = (v: Buffer) => hdb.iconv.decode(v, 'cesu8')

const isLob = (v: unknown): v is Lob => typeof (v as Lob | null)?.read === 'function' && !Buffer.isBuffer(v)

/** A value as hdb returns it, converted to the unified value model; LOBs are read completely. */
async function cellValue(v: unknown, type: string): Promise<CellValue> {
  if (v === null || v === undefined) return null
  if (isLob(v)) {
    const lob = v
    v = await new Promise<Buffer>((resolve, reject) => lob.read((e, data) => (e ? reject(e) : resolve(data))))
  }
  if (Buffer.isBuffer(v)) {
    if (TEXT_LOB.has(type)) return cesu8(v)
    if (GEOMETRY.has(type)) return wkbToText(v)
  }
  // BIGINT and decimals as exact text.
  if (EXACT.has(type) && (typeof v === 'number' || typeof v === 'string')) return String(v)
  // `2024-01-02 03:04:05.1230000` → `2024-01-02T03:04:05.123`
  if (TEMPORAL.has(type) && typeof v === 'string') {
    return v
      .replace(' ', 'T')
      .replace(/Z$/, '')
      .replace(/(\.\d*?)0+$/, '$1')
      .replace(/\.$/, '')
  }
  return normalizeValue(v)
}

/** `offset`: start of the failing statement in the SQL passed to `execute`, to place the error position. */
function wrap(e: unknown, offset?: number): DbError {
  if (e instanceof DbError) return e
  const err = e as { message?: string; code?: string | number; position?: number }
  if (err.code === CANCELLED) return new AppError('cancelled', 'Query was cancelled', { code: String(CANCELLED) })
  // 0-based offset in the statement (`line 1 col 10 (at pos 9)`); 0 when HANA reports none.
  return new DbError(
    err.message ?? String(e),
    err.code === undefined ? undefined : String(err.code),
    offset !== undefined && err.position ? offset + err.position : undefined,
  )
}

async function connect(c: ConnectionConfig): Promise<Client> {
  const client = hdb.createClient({
    host: c.host ?? 'localhost',
    port: c.port ?? 30015,
    user: c.user,
    password: c.password,
    databaseName: c.database || undefined,
    useTLS: c.ssl,
    ...(c.ssl && {
      ca: c.sslCa ? [await readFile(c.sslCa)] : undefined,
      rejectUnauthorized: !c.sslInsecure,
      servername: c.sslServerName,
    }),
  })
  // Network errors of an idle connection surface on the next call instead of crashing.
  client.on('error', () => {})
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new DbError(`No connection within ${CONNECT_TIMEOUT_MS / 1000} s`, 'ETIMEDOUT'))
      try {
        client.end()
      } catch {
        // Not connected far enough to close.
      }
    }, CONNECT_TIMEOUT_MS)
    client.connect((e) => {
      clearTimeout(timer)
      if (e) reject(wrap(e))
      else resolve()
    })
  })
  return client
}

/** String literal for the catalog queries (HANA doubles quotes, no backslash escapes). */
const lit = (v: string) => hanaSql.stringLiteral(v)

const SQL = {
  schemas: `
    select schema_name as name from schemas
    where (has_privileges = 'TRUE' or schema_name = current_schema)
      and schema_name <> 'SYS' and schema_name not like '\\_SYS%' escape '\\'
    order by schema_name`,
  tables: (s: string) => `
    select t.table_name as name, 'table' as kind, m.record_count as row_estimate, t.comments as comment
    from tables t
    left join m_tables m on m.schema_name = t.schema_name and m.table_name = t.table_name
    where t.schema_name = ${lit(s)}
    union all
    select v.view_name, 'view', null, v.comments from views v where v.schema_name = ${lit(s)}
    order by 1`,
  columns: (s: string, t: string) => `
    select c.column_name as name,
      c.data_type_name || case
        when c.data_type_name in ('VARCHAR', 'NVARCHAR', 'CHAR', 'NCHAR', 'VARBINARY', 'BINARY', 'ALPHANUM', 'SHORTTEXT')
          then '(' || c.length || ')'
        when c.data_type_name = 'DECIMAL' and c.scale is not null then '(' || c.length || ',' || c.scale || ')'
        else '' end as type,
      c.is_nullable,
      (select count(*) from constraints k where k.schema_name = c.schema_name and k.table_name = c.table_name
        and k.column_name = c.column_name and k.is_primary_key = 'TRUE') as pk,
      (select top 1 r.referenced_schema_name || char(10) || r.referenced_table_name || char(10) || r.referenced_column_name
        from referential_constraints r where r.schema_name = c.schema_name and r.table_name = c.table_name
        and r.column_name = c.column_name) as ref,
      (select string_agg(i.index_name, char(10) order by i.index_name) from index_columns i
        where i.schema_name = c.schema_name and i.table_name = c.table_name and i.column_name = c.column_name
        and ifnull(i."CONSTRAINT", '') <> 'PRIMARY KEY') as idx,
      c.comments as comment
    from (
      select schema_name, table_name, column_name, position, data_type_name, length, scale, is_nullable, comments
      from table_columns
      union all
      select schema_name, view_name, column_name, position, data_type_name, length, scale, is_nullable, comments
      from view_columns
    ) c
    where c.schema_name = ${lit(s)} and c.table_name = ${lit(t)}
    order by c.position`,
  indexes: (s: string, t: string) => `
    select index_name as name, string_agg(column_name, char(10) order by position) as cols,
      max(case when "CONSTRAINT" like '%UNIQUE%' or "CONSTRAINT" = 'PRIMARY KEY' then 1 else 0 end) as is_unique,
      max(case when "CONSTRAINT" = 'PRIMARY KEY' then 1 else 0 end) as pk
    from index_columns where schema_name = ${lit(s)} and table_name = ${lit(t)}
    group by index_name
    order by pk desc, index_name`,
  routines: (s: string) => `
    select procedure_name as name, 'procedure' as kind from procedures where schema_name = ${lit(s)}
    union all
    select function_name, 'function' from functions where schema_name = ${lit(s)}
    order by 1`,
  foreignKeys: (s: string, t?: string) => `
    select constraint_name as name, schema_name as "schema", table_name as "table", column_name as col,
      referenced_schema_name as ref_schema, referenced_table_name as ref_table, referenced_column_name as ref_col
    from referential_constraints
    where (schema_name = ${lit(s)}${t === undefined ? '' : ` and table_name = ${lit(t)}`})
       or (referenced_schema_name = ${lit(s)}${t === undefined ? '' : ` and referenced_table_name = ${lit(t)}`})
    order by schema_name, table_name, constraint_name, position`,
  // Without the privilege CATALOG READ only the own connections are listed.
  sessions: `
    select c.connection_id as id, c.user_name, c.current_schema_name, c.client_host, c.connection_status,
      c.transaction_id,
      (select top 1 a.statement_string from m_active_statements a where a.connection_id = c.connection_id) as query,
      (select top 1 seconds_between(a.last_executed_time, current_timestamp) from m_active_statements a
        where a.connection_id = c.connection_id) as seconds,
      (select string_agg(to_varchar(b.lock_owner_connection_id), char(10)) from m_blocked_transactions b
        where b.blocked_connection_id = c.connection_id) as blocked_by
    from m_connections c
    where c.connection_id <> current_connection and c.connection_type = 'Remote' and c.connection_status <> ''
    order by c.connection_id`,
}

/** Statement that starts a transaction: until COMMIT or ROLLBACK, statements are no longer committed one by one. */
const TRANSACTION_START = /^(?:set\s+transaction|savepoint)\b/
const TRANSACTION_END = /^(?:commit|rollback)\b(?!\s+(?:work\s+)?to\b)/

class HanaSession implements Session {
  private running = false
  private inTransaction = false
  private connectionId: Promise<string>

  constructor(
    private client: Client,
    private config: ConnectionConfig,
  ) {
    this.connectionId = this.rows<{ ID: number }>('select current_connection as id from dummy').then((r) =>
      String(r[0]!.ID),
    )
    this.connectionId.catch(() => {})
  }

  /** All rows of a catalog query, as objects (LOBs read completely). */
  private rows<T>(sql: string): Promise<T[]> {
    return new Promise((resolve, reject) =>
      this.client.exec(sql, (e, ...results) => {
        if (e) return reject(wrap(e))
        // CALL answers with the scalar parameters first, then one array per result set.
        resolve((results.find(Array.isArray) ?? []) as T[])
      }),
    )
  }

  private raw(sql: string): Promise<unknown[]> {
    return new Promise((resolve, reject) =>
      this.client.execute(sql, { rowsAsArray: true }, (e, ...results) => (e ? reject(e) : resolve(results))),
    )
  }

  /** `raw` with bound values: a prepared statement, to drop once its result sets are read. */
  private prepared(sql: string, values: unknown[]): Promise<{ results: unknown[]; statement: Statement }> {
    return new Promise((resolve, reject) =>
      this.client.prepare(sql, (e, statement) => {
        if (e) return reject(e)
        statement.execute(values, { rowsAsArray: true }, (e, ...results) => {
          if (!e) return resolve({ results, statement })
          statement.drop()
          reject(e)
        })
      }),
    )
  }

  /** Runs the statements of `sql` one by one; `onResult` gets each result set and closes it. */
  private async run(
    sql: string,
    params: QueryParams | undefined,
    onResult: (rs: ResultSet, range: { from: number; to: number }) => Promise<void>,
  ): Promise<number | undefined> {
    let affected: number | undefined
    this.running = true
    try {
      for (const range of splitStatements(sql, 'hana')) {
        const text = sql.slice(range.from, range.to)
        const code = maskLiterals(text, 'hana').trim().toLowerCase()
        if (TRANSACTION_START.test(code) && !this.inTransaction) {
          this.client.setAutoCommit(false)
          this.inTransaction = true
        }
        const bound = bindParams(text, 'hana', params)
        let results: unknown[]
        let statement: Statement | undefined
        try {
          if (bound.values.length) ({ results, statement } = await this.prepared(bound.sql, bound.values.map(jsValue)))
          else results = await this.raw(text)
        } catch (e) {
          const err = wrap(e, 0)
          if (err.position !== undefined) err.position = range.from + bound.offset(err.position)
          throw err
        }
        if (TRANSACTION_END.test(code) && this.inTransaction) {
          this.client.setAutoCommit(true)
          this.inTransaction = false
        }
        try {
          for (const r of results) {
            if (typeof r === 'number') affected = (affected ?? 0) + r
            else if (r && typeof (r as ResultSet).createArrayStream === 'function')
              await onResult(r as ResultSet, range)
          }
        } finally {
          statement?.drop()
        }
      }
    } catch (e) {
      throw wrap(e)
    } finally {
      this.running = false
    }
    return affected
  }

  /** Reads batches of `rs` (rows as arrays, see `raw`) until `take` returns false, then closes it. */
  private async read(rs: ResultSet, take: (rows: CellValue[][]) => Promise<boolean>): Promise<void> {
    const types = rs.metadata.map(typeName)
    const stream = rs.createArrayStream()
    try {
      for await (const batch of stream as AsyncIterable<unknown[][]>) {
        const rows = await Promise.all(batch.map((row) => Promise.all(row.map((v, i) => cellValue(v, types[i]!)))))
        if (!(await take(rows))) break
      }
    } finally {
      stream.destroy()
      await new Promise<void>((resolve) => rs.close(() => resolve()))
    }
  }

  async execute(sql: string, { rowLimit, params }: ExecuteOptions): Promise<QueryResult> {
    const started = performance.now()
    const sets: ColwerkResultSet[] = []
    const affectedRows = await this.run(sql, params, async (rs, statement) => {
      const set: ColwerkResultSet = { columns: columns(rs), rows: [], truncated: false, statement }
      sets.push(set)
      await this.read(rs, async (rows) => {
        set.rows.push(...rows.slice(0, rowLimit - set.rows.length))
        if (set.rows.length < rowLimit) return true
        set.truncated = rows.length > 0
        return false
      })
    })
    return {
      resultSets: sets,
      affectedRows: sets.length ? undefined : affectedRows,
      durationMs: performance.now() - started,
      transaction: this.inTransaction ? 'open' : 'idle',
    }
  }

  async stream(sql: string, sink: RowSink, params?: QueryParams): Promise<void> {
    let first = true
    await this.run(sql, params, async (rs) => {
      if (!first) return this.read(rs, async () => false)
      first = false
      sink.columns(columns(rs))
      await this.read(rs, async (rows) => {
        for (let i = 0; i < rows.length; i += STREAM_BATCH) await sink.rows(rows.slice(i, i + STREAM_BATCH))
        return true
      })
    })
  }

  /** hdb cannot interrupt a request: another connection cancels the statement of this one. */
  async cancel(): Promise<void> {
    if (!this.running) return
    const id = await this.connectionId
    const other = await connect(this.config)
    try {
      await new Promise<void>((resolve, reject) =>
        other.exec(`alter system cancel session '${id}'`, (e) => (e ? reject(wrap(e)) : resolve())),
      )
    } finally {
      other.end()
    }
  }

  async transactionState(): Promise<TransactionState | undefined> {
    return this.inTransaction ? 'open' : 'idle'
  }

  async sessions(): Promise<ServerSession[]> {
    const rows = await this.rows<Record<string, string | number | null>>(SQL.sessions)
    return rows.map((r): ServerSession => {
      const status = r.CONNECTION_STATUS as string | null
      const blockedBy = r.BLOCKED_BY ? String(r.BLOCKED_BY).split('\n') : []
      return {
        id: String(r.ID),
        user: r.USER_NAME as string | null,
        database: r.CURRENT_SCHEMA_NAME as string | null,
        client: r.CLIENT_HOST as string | null,
        application: null,
        state: status?.toLowerCase() ?? null,
        active: status === 'RUNNING' || (r.TRANSACTION_ID !== null && Number(r.TRANSACTION_ID) > 0),
        seconds: r.SECONDS === null || r.SECONDS === undefined ? null : Number(r.SECONDS),
        query: r.QUERY as string | null,
        wait: blockedBy.length ? 'Lock' : null,
        blockedBy,
      }
    })
  }

  async stopSession(id: string, action: SessionAction): Promise<void> {
    if (!/^\d+$/.test(id)) throw new AppError('sessionNotFound', `Session ${id} not found`)
    await this.rows(`alter system ${action === 'cancel' ? 'cancel' : 'disconnect'} session '${id}'`)
  }

  async introspect<R extends IntrospectRequest>(req: R): Promise<IntrospectResult<R>> {
    type Row = Record<string, string | number | null>
    const str = (v: unknown) => (v === null || v === undefined || v === '' ? null : String(v))
    if (req.kind === 'databases') {
      const rows = await this.rows<Row>('select database_name as name from m_database')
      return rows.map((r) => ({ name: r.NAME as string })) as IntrospectResult<R>
    }
    if (req.kind === 'schemas') {
      const rows = await this.rows<Row>(SQL.schemas)
      return rows.map((r) => ({ name: r.NAME as string })) as IntrospectResult<R>
    }
    if (req.kind === 'tables') {
      const rows = await this.rows<Row>(SQL.tables(req.schema))
      return rows.map((r): TableInfo => ({
        schema: req.schema,
        name: r.NAME as string,
        kind: r.KIND as TableInfo['kind'],
        rowEstimate: r.ROW_ESTIMATE === null || r.ROW_ESTIMATE === undefined ? null : Number(r.ROW_ESTIMATE),
        comment: str(r.COMMENT),
        partitioning: null,
        clustering: null,
      })) as IntrospectResult<R>
    }
    if (req.kind === 'columns') {
      const rows = await this.rows<Row>(SQL.columns(req.schema, req.table))
      return rows.map((r): ColumnInfo => {
        const [schema, table, column] = str(r.REF)?.split('\n') ?? []
        return {
          name: r.NAME as string,
          type: r.TYPE as string,
          nullable: r.IS_NULLABLE === 'TRUE',
          primaryKey: Number(r.PK) > 0,
          references: schema && table && column ? { schema, table, column } : undefined,
          indexes: r.IDX ? String(r.IDX).split('\n') : [],
          comment: str(r.COMMENT),
        }
      }) as IntrospectResult<R>
    }
    if (req.kind === 'indexes') {
      const rows = await this.rows<Row>(SQL.indexes(req.schema, req.table))
      return rows.map((r): IndexInfo => ({
        name: r.NAME as string,
        columns: r.COLS ? String(r.COLS).split('\n') : [],
        unique: Number(r.IS_UNIQUE) > 0,
        primary: Number(r.PK) > 0,
      })) as IntrospectResult<R>
    }
    if (req.kind === 'routines') {
      const rows = await this.rows<Row>(SQL.routines(req.schema))
      return rows.map((r) => ({ name: r.NAME, kind: r.KIND })) as IntrospectResult<R>
    }
    if (req.kind === 'foreignKeys') {
      const rows = await this.rows<Row>(SQL.foreignKeys(req.schema, req.table))
      return groupForeignKeys(
        rows.map((r): ForeignKeyRow => ({
          name: r.NAME as string,
          schema: r.schema as string,
          table: r.table as string,
          col: r.COL as string,
          ref_schema: r.REF_SCHEMA as string,
          ref_table: r.REF_TABLE as string,
          ref_col: r.REF_COL as string,
        })),
      ) as IntrospectResult<R>
    }
    // Kinds not in the manifest's schemaObjects.
    if (isSchemaObjectRequest(req)) return [] as unknown as IntrospectResult<R>
    // GET_OBJECT_DEFINITION covers tables, views, procedures and functions.
    const rows = await this.rows<Row>(`call get_object_definition(${lit(req.schema)}, ${lit(req.name)})`)
    const ddl = rows.map((r) => {
      const v = r.OBJECT_CREATION_STATEMENT as unknown
      return Buffer.isBuffer(v) ? cesu8(v) : String(v ?? '')
    })
    if (!ddl.some((d) => d.trim())) {
      throw new AppError('objectNotFound', `${req.schema}.${req.name} not found`, {
        params: { name: `${req.schema}.${req.name}` },
      })
    }
    return ddl.map((d) => `${d.trim()};`).join('\n\n') as IntrospectResult<R>
  }

  async close(): Promise<void> {
    this.client.end()
  }
}

const columns = (rs: ResultSet): ResultColumn[] =>
  rs.metadata.map((m) => ({ name: m.columnDisplayName, type: typeName(m) }))

export const hanaDriver: Driver = {
  async connect(config) {
    return new HanaSession(await connect(config), config)
  },
}
