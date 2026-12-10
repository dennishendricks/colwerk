// Oracle Database through node-oracledb in thin mode (pure JavaScript, no Oracle Client libraries)
import oracledb from 'oracledb'
import type { Connection, ExecuteOptions, Metadata, Result, ResultSet } from 'oracledb'
import { groupForeignKeys, type ForeignKeyRow } from '../../core/drivers/foreign-keys.ts'
import { bindParams, jsValue, type QueryParam, type QueryParams } from '../../core/sql/params.ts'
import { maskLiterals, splitStatements } from '../../core/sql/split.ts'
import {
  AppError,
  type CellValue,
  type ColumnInfo,
  type ConnectionConfig,
  DbError,
  type Driver,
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

const CANCELLED = 'ORA-01013'

const pad = (n: number, width = 2) => String(n).padStart(width, '0')

/**
 * DATE and TIMESTAMP without zone: thin mode creates the Date from the value's fields in local time, so the local
 * fields give them back unchanged (to milliseconds, the precision of a Date).
 */
const localIso = (d: Date) =>
  `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${d.getMilliseconds() ? `.${pad(d.getMilliseconds(), 3)}` : ''}`

/** NUMBER as text, with a leading zero (`.5` → `0.5`). */
const numberText = (v: string) => v.replace(/^(-?)\./, '$10.')

// NUMBER is exact: small integers as numbers, everything else as string; dates as ISO 8601; LOBs and intervals as text.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the column metadata does not depend on the row type
type Meta = Metadata<any>

/** Converter of non-null values, in the generic form node-oracledb's types ask for. */
const convert =
  <V>(fn: (v: V) => unknown) =>
  <T>(arg: T | null) =>
    arg === null ? null : fn(arg as unknown as V)

const fetchTypeHandler: ExecuteOptions['fetchTypeHandler'] = (m: Meta) => {
  switch (m.dbType) {
    case oracledb.DB_TYPE_NUMBER:
      if (m.scale === 0 && m.precision && m.precision <= 15) return undefined
      return { type: oracledb.STRING, converter: convert(numberText) }
    case oracledb.DB_TYPE_DATE:
    case oracledb.DB_TYPE_TIMESTAMP:
      return { converter: convert(localIso) }
    // Points in time: as UTC.
    case oracledb.DB_TYPE_TIMESTAMP_TZ:
    case oracledb.DB_TYPE_TIMESTAMP_LTZ:
      return { converter: convert((d: Date) => d.toISOString().replace('.000Z', 'Z')) }
    case oracledb.DB_TYPE_CLOB:
    case oracledb.DB_TYPE_NCLOB:
    case oracledb.DB_TYPE_INTERVAL_DS:
    case oracledb.DB_TYPE_INTERVAL_YM:
      return { type: oracledb.STRING }
    case oracledb.DB_TYPE_BLOB:
      return { type: oracledb.BUFFER }
    case oracledb.DB_TYPE_VECTOR:
      return { converter: convert((v: ArrayLike<number>) => Array.from(v)) }
    case oracledb.DB_TYPE_OBJECT:
      // Object types (e.g. SDO_GEOMETRY) as their attributes.
      return { converter: convert((v: { toJSON(): unknown }) => v.toJSON()) }
  }
  return undefined
}

function typeName(m: Meta): string {
  const name = m.dbTypeName ?? String(m.dbType)
  if (name === 'NUMBER' && m.precision) return `NUMBER(${m.precision},${m.scale ?? 0})`
  if ((name === 'VARCHAR2' || name === 'RAW') && m.byteSize) return `${name}(${m.byteSize})`
  return name
}

const resultColumns = (meta: Meta[]): ResultColumn[] => meta.map((m) => ({ name: m.name, type: typeName(m) }))

/** `offset`: start of the failing statement in the SQL passed to `execute`, to place the error position. */
function wrap(e: unknown, offset?: number): DbError {
  if (e instanceof DbError) return e
  const err = e as { message?: string; code?: string; offset?: number }
  if (err.code === CANCELLED) return new AppError('cancelled', 'Query was cancelled', { code: CANCELLED })
  // Oracle reports 0 when it has no position.
  const position = offset !== undefined && err.offset ? offset + err.offset : undefined
  return new DbError(err.message ?? String(e), err.code, position)
}

function connectString(c: ConnectionConfig): string {
  // A full connect descriptor `(DESCRIPTION=…)` is taken as it is.
  if (c.host?.trim().startsWith('(')) return c.host.trim()
  // Easy Connect would take `?…` as parameters (e.g. ssl_server_dn_match=false) and `/` as a further part.
  for (const value of [c.host, c.database]) {
    if (value && /[?/\s]/.test(value)) {
      throw new AppError('invalidConnectString', `Host and service name must not contain ?, / or spaces: ${value}`, {
        params: { value },
      })
    }
  }
  return `${c.ssl ? 'tcps://' : ''}${c.host ?? 'localhost'}:${c.port ?? 1521}${c.database ? `/${c.database}` : ''}`
}

const SQL = {
  schemas: `
    select username as name from all_users u
    where oracle_maintained = 'N' and (username = user or exists (select 1 from all_objects o where o.owner = u.username))
    order by username`,
  tables: `
    select t.table_name as name,
      case when exists (select 1 from all_mviews m where m.owner = t.owner and m.mview_name = t.table_name)
        then 'materialized view' else 'table' end as kind,
      t.num_rows as row_estimate, c.comments as "comment",
      (select p.partitioning_type || ' (' ||
          (select listagg(k.column_name, ', ') within group (order by k.column_position) from all_part_key_columns k
            where k.owner = p.owner and k.name = p.table_name and k.object_type = 'TABLE') || ')'
        from all_part_tables p where p.owner = t.owner and p.table_name = t.table_name) as partitioning,
      case when t.iot_type = 'IOT' then (select k.index_name from all_constraints k
        where k.owner = t.owner and k.table_name = t.table_name and k.constraint_type = 'P') end as clustering
    from all_tables t
    left join all_tab_comments c on c.owner = t.owner and c.table_name = t.table_name
    where t.owner = :s and t.nested = 'NO' and t.secondary = 'N' and t.dropped = 'NO' and nvl(t.iot_type, '-') <> 'IOT_OVERFLOW'
    union all
    select v.view_name, 'view', null, c.comments, null, null
    from all_views v
    left join all_tab_comments c on c.owner = v.owner and c.table_name = v.view_name
    where v.owner = :s
    order by 1`,
  columns: `
    select c.column_name as name,
      c.data_type || case
        when c.data_type in ('VARCHAR2', 'NVARCHAR2', 'CHAR', 'NCHAR') then '(' || c.char_length || ')'
        when c.data_type = 'RAW' then '(' || c.data_length || ')'
        when c.data_type = 'NUMBER' and c.data_precision is not null then '(' || c.data_precision || ',' || c.data_scale || ')'
      end as type,
      c.nullable,
      (select count(*) from all_constraints k join all_cons_columns kc
          on kc.owner = k.owner and kc.constraint_name = k.constraint_name
        where k.owner = c.owner and k.table_name = c.table_name and k.constraint_type = 'P'
          and kc.column_name = c.column_name) as pk,
      (select rc.owner || chr(10) || rc.table_name || chr(10) || rc.column_name
        from all_constraints k
        join all_cons_columns kc on kc.owner = k.owner and kc.constraint_name = k.constraint_name
        join all_cons_columns rc on rc.owner = k.r_owner and rc.constraint_name = k.r_constraint_name
          and rc.position = kc.position
        where k.owner = c.owner and k.table_name = c.table_name and k.constraint_type = 'R'
          and kc.column_name = c.column_name and rownum = 1) as ref,
      (select listagg(i.index_name, chr(10)) within group (order by i.index_name) from all_ind_columns i
        where i.table_owner = c.owner and i.table_name = c.table_name and i.column_name = c.column_name
          and not exists (select 1 from all_constraints k where k.owner = i.index_owner
            and k.index_name = i.index_name and k.constraint_type = 'P')) as idx,
      m.comments as "comment"
    from all_tab_columns c
    left join all_col_comments m on m.owner = c.owner and m.table_name = c.table_name and m.column_name = c.column_name
    where c.owner = :s and c.table_name = :t
    order by c.column_id`,
  indexes: `
    select i.index_name as name,
      listagg(ic.column_name, chr(10)) within group (order by ic.column_position) as cols,
      i.uniqueness,
      (select count(*) from all_constraints k where k.owner = i.table_owner and k.table_name = i.table_name
        and k.index_name = i.index_name and k.constraint_type = 'P') as pk
    from all_indexes i
    join all_ind_columns ic on ic.index_owner = i.owner and ic.index_name = i.index_name
    where i.table_owner = :s and i.table_name = :t
    group by i.owner, i.index_name, i.uniqueness, i.table_owner, i.table_name
    order by pk desc, i.index_name`,
  routines: `
    select object_name as name, lower(object_type) as kind from all_objects
    where owner = :s and object_type in ('FUNCTION', 'PROCEDURE')
    order by object_name`,
  foreignKeys: `
    select k.constraint_name as name, k.owner as "schema", k.table_name as "table", kc.column_name as col,
      rc.owner as ref_schema, rc.table_name as ref_table, rc.column_name as ref_col
    from all_constraints k
    join all_cons_columns kc on kc.owner = k.owner and kc.constraint_name = k.constraint_name
    join all_cons_columns rc on rc.owner = k.r_owner and rc.constraint_name = k.r_constraint_name
      and rc.position = kc.position
    where k.constraint_type = 'R'
      and ((k.owner = :s and (:t is null or k.table_name = :t)) or (rc.owner = :s and (:t is null or rc.table_name = :t)))
    order by k.owner, k.table_name, k.constraint_name, kc.position`,
  routineTypes: `
    select object_type as type from all_objects
    where owner = :s and object_name = :n and object_type in ('FUNCTION', 'PROCEDURE')
    order by object_type`,
  // Without the sequences of identity columns.
  sequences: `
    select s.sequence_name as name from all_sequences s
    where s.sequence_owner = :s and not exists (select 1 from all_tab_identity_cols i
                                                 where i.owner = s.sequence_owner and i.sequence_name = s.sequence_name)
    order by 1`,
  // trigger_type: e.g. `BEFORE EACH ROW`, `AFTER STATEMENT`, `INSTEAD OF`, `COMPOUND`.
  triggers: `
    select trigger_name as name, table_name as "table",
      replace(replace(trigger_type, ' EACH ROW'), ' STATEMENT') || ' ' || triggering_event as event
    from all_triggers
    where owner = :s and base_object_type in ('TABLE', 'VIEW') and (:t is null or table_name = :t)
    order by 2, 1`,
  // Without the NOT NULL constraints of columns.
  checks: `
    select constraint_name as name, search_condition_vc as expression from all_constraints
    where owner = :s and table_name = :t and constraint_type = 'C'
      and not regexp_like(search_condition_vc, '^"[^"]+" IS NOT NULL$')
    order by 1`,
  isMview: `select count(*) as n from all_mviews where owner = :s and mview_name = :n`,
  ddl: `select dbms_metadata.get_ddl(:type, :n, :s) from dual`,
  dependentDdl: `select dbms_metadata.get_dependent_ddl(:type, :n, :s) from dual`,
  // DDL without storage clauses, each statement with its terminator (`;`, PL/SQL `/`).
  ddlTransforms: `
    begin
      dbms_metadata.set_transform_param(dbms_metadata.session_transform, 'SEGMENT_ATTRIBUTES', false);
      dbms_metadata.set_transform_param(dbms_metadata.session_transform, 'SQLTERMINATOR', true);
    end;`,
  // Needs SELECT on V$SESSION and V$SQL (e.g. SELECT_CATALOG_ROLE).
  sessions: `
    select s.sid || ',' || s.serial# as id, s.username, s.schemaname, s.machine, s.program, s.status,
      s.last_call_et as seconds, s.taddr,
      (select q.sql_text from v$sql q where q.sql_id = s.sql_id and rownum = 1) as query,
      case when s.wait_class <> 'Idle' then s.event end as wait,
      case when s.blocking_session is not null then s.blocking_session || ',' ||
        (select b.serial# from v$session b where b.sid = s.blocking_session) end as blocked_by
    from v$session s
    where s.type = 'USER' and s.sid <> sys_context('userenv', 'sid')
    order by s.sid`,
}

/** Statement that starts a transaction: until COMMIT or ROLLBACK, statements are no longer committed one by one. */
const TRANSACTION_START = /^(?:set\s+transaction|savepoint)\b/
const TRANSACTION_END = /^(?:commit|rollback)\b(?!\s+(?:work\s+)?to\b)/

// Booleans as 1 and 0: before 23ai SQL has no BOOLEAN to bind to.
const bindValue = (p: QueryParam) =>
  p.type === 'boolean' && p.value !== null ? (p.value === 'true' ? 1 : 0) : jsValue(p)

class OracleSession implements Session {
  private running = false
  /** Inside a transaction started by `set transaction` or `savepoint`; otherwise every statement commits. */
  private inTransaction = false

  constructor(private conn: Connection) {}

  /**
   * Runs the statements of `sql` one by one (Oracle takes one per call); `onResult` gets each open result set,
   * including implicit results of PL/SQL (DBMS_SQL.RETURN_RESULT), and closes it.
   */
  private async run(
    sql: string,
    params: QueryParams | undefined,
    onResult: (rs: ResultSet<unknown[]>, range: { from: number; to: number }) => Promise<void>,
  ): Promise<number | undefined> {
    let affected: number | undefined
    this.running = true
    try {
      for (const range of splitStatements(sql, 'oracle')) {
        const text = sql.slice(range.from, range.to)
        const code = maskLiterals(text, 'oracle').trim().toLowerCase()
        if (TRANSACTION_START.test(code)) this.inTransaction = true
        const bound = bindParams(text, 'oracle', params)
        let result: Result<unknown[]>
        try {
          result = await this.conn.execute<unknown[]>(bound.sql, bound.values.map(bindValue), {
            resultSet: true,
            outFormat: oracledb.OUT_FORMAT_ARRAY,
            autoCommit: !this.inTransaction,
            fetchTypeHandler,
          })
        } catch (e) {
          const err = wrap(e, 0)
          if (err.position !== undefined) err.position = range.from + bound.offset(err.position)
          throw err
        }
        if (TRANSACTION_END.test(code)) this.inTransaction = false
        if (result.resultSet) await onResult(result.resultSet, range)
        for (const rs of (result.implicitResults ?? []) as ResultSet<unknown[]>[]) await onResult(rs, range)
        if (result.rowsAffected !== undefined) affected = (affected ?? 0) + result.rowsAffected
      }
    } catch (e) {
      throw wrap(e)
    } finally {
      this.running = false
    }
    return affected
  }

  async execute(sql: string, { rowLimit, params }: { rowLimit: number; params?: QueryParams }): Promise<QueryResult> {
    const started = performance.now()
    const sets: ColwerkResultSet[] = []
    const affectedRows = await this.run(sql, params, async (rs, statement) => {
      try {
        const rows = await rs.getRows(rowLimit + 1)
        sets.push({
          columns: resultColumns(rs.metaData),
          rows: rows.slice(0, rowLimit).map((r) => r.map(normalizeValue)),
          truncated: rows.length > rowLimit,
          statement,
        })
      } finally {
        await rs.close()
      }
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
      try {
        if (!first) return
        first = false
        sink.columns(resultColumns(rs.metaData))
        for (;;) {
          const rows = await rs.getRows(STREAM_BATCH)
          if (!rows.length) break
          await sink.rows(rows.map((r) => r.map(normalizeValue) as CellValue[]))
        }
      } finally {
        await rs.close()
      }
    })
  }

  async cancel(): Promise<void> {
    if (this.running) await this.conn.break()
  }

  async transactionState(): Promise<TransactionState | undefined> {
    return this.inTransaction ? 'open' : 'idle'
  }

  private async query<T>(sql: string, binds: Record<string, string | null> = {}): Promise<T[]> {
    try {
      const result = await this.conn.execute<T>(sql, binds, {
        outFormat: oracledb.OUT_FORMAT_OBJECT,
        fetchTypeHandler,
      })
      return result.rows ?? []
    } catch (e) {
      throw wrap(e)
    }
  }

  async sessions(): Promise<ServerSession[]> {
    type Row = Record<string, string | number | null>
    const rows = await this.query<Row>(SQL.sessions)
    return rows.map((r): ServerSession => {
      const status = r.STATUS as string | null
      const blocker = r.BLOCKED_BY as string | null
      return {
        id: r.ID as string,
        user: r.USERNAME as string | null,
        database: r.SCHEMANAME as string | null,
        client: r.MACHINE as string | null,
        application: r.PROGRAM as string | null,
        state: status?.toLowerCase() ?? null,
        active: status === 'ACTIVE' || r.TADDR !== null,
        seconds: r.SECONDS === null ? null : Number(r.SECONDS),
        query: r.QUERY as string | null,
        wait: (r.WAIT as string | null) ?? null,
        blockedBy: blocker ? [blocker] : [],
      }
    })
  }

  async stopSession(id: string, action: SessionAction): Promise<void> {
    if (!/^\d+,\d+$/.test(id)) throw new AppError('sessionNotFound', `Session ${id} not found`)
    // CANCEL SQL needs Oracle 18c.
    await this.query(`alter system ${action === 'cancel' ? 'cancel sql' : 'kill session'} '${id}'`)
  }

  async introspect<R extends IntrospectRequest>(req: R): Promise<IntrospectResult<R>> {
    type Row = Record<string, string | number | null>
    const str = (v: unknown) => (v === null || v === undefined ? null : String(v))
    // One database per connection: the pluggable database (or the database) of the service.
    if (req.kind === 'databases') {
      const rows = await this.query<Row>(`select sys_context('userenv', 'con_name') as name from dual`)
      return rows.map((r) => ({ name: r.NAME as string })) as IntrospectResult<R>
    }
    if (req.kind === 'schemas') {
      const rows = await this.query<Row>(SQL.schemas)
      return rows.map((r) => ({ name: r.NAME as string })) as IntrospectResult<R>
    }
    if (req.kind === 'tables') {
      const rows = await this.query<Row>(SQL.tables, { s: req.schema })
      return rows.map((r): TableInfo => ({
        schema: req.schema,
        name: r.NAME as string,
        kind: r.KIND as TableInfo['kind'],
        rowEstimate: r.ROW_ESTIMATE === null ? null : Number(r.ROW_ESTIMATE),
        comment: str(r.comment),
        partitioning: str(r.PARTITIONING),
        clustering: str(r.CLUSTERING),
      })) as IntrospectResult<R>
    }
    if (req.kind === 'columns') {
      const rows = await this.query<Row>(SQL.columns, { s: req.schema, t: req.table })
      return rows.map((r): ColumnInfo => {
        const [schema, table, column] = str(r.REF)?.split('\n') ?? []
        return {
          name: r.NAME as string,
          type: r.TYPE as string,
          nullable: r.NULLABLE === 'Y',
          primaryKey: Number(r.PK) > 0,
          references: schema && table && column ? { schema, table, column } : undefined,
          indexes: r.IDX ? String(r.IDX).split('\n') : [],
          comment: str(r.comment),
        }
      }) as IntrospectResult<R>
    }
    if (req.kind === 'indexes') {
      const rows = await this.query<Row>(SQL.indexes, { s: req.schema, t: req.table })
      return rows.map((r): IndexInfo => ({
        name: r.NAME as string,
        columns: r.COLS ? String(r.COLS).split('\n') : [],
        unique: r.UNIQUENESS === 'UNIQUE',
        primary: Number(r.PK) > 0,
      })) as IntrospectResult<R>
    }
    if (req.kind === 'routines') {
      const rows = await this.query<Row>(SQL.routines, { s: req.schema })
      return rows.map((r) => ({ name: r.NAME, kind: r.KIND })) as IntrospectResult<R>
    }
    if (req.kind === 'foreignKeys') {
      const rows = await this.query<Row>(SQL.foreignKeys, { s: req.schema, t: req.table ?? null })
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
    if (req.kind === 'sequences') {
      const rows = await this.query<Row>(SQL.sequences, { s: req.schema })
      return rows.map((r) => ({ name: r.NAME })) as IntrospectResult<R>
    }
    if (req.kind === 'triggers') {
      const rows = await this.query<Row>(SQL.triggers, { s: req.schema, t: req.table ?? null })
      return rows.map((r) => ({ name: r.NAME, table: r.table, event: r.EVENT })) as IntrospectResult<R>
    }
    if (req.kind === 'checks') {
      const rows = await this.query<Row>(SQL.checks, { s: req.schema, t: req.table })
      return rows.map((r) => ({ name: r.NAME, expression: r.EXPRESSION })) as IntrospectResult<R>
    }
    // Kinds not in the manifest's schemaObjects.
    if (isSchemaObjectRequest(req)) return [] as unknown as IntrospectResult<R>
    const isMview = async () => Number((await this.query<Row>(SQL.isMview, { s: req.schema, n: req.name }))[0]!.N) > 0
    const types =
      req.object === 'routine'
        ? (await this.query<Row>(SQL.routineTypes, { s: req.schema, n: req.name })).map((r) => r.TYPE as string)
        : req.object === 'view' && (await isMview())
          ? ['MATERIALIZED_VIEW']
          : [req.object.toUpperCase()]
    const notFound = () =>
      new AppError('objectNotFound', `${req.schema}.${req.name} not found`, {
        params: { name: `${req.schema}.${req.name}` },
      })
    if (!types.length) throw notFound()
    await this.query(SQL.ddlTransforms)
    const text = (rows: Row[]) => String(Object.values(rows[0] ?? {})[0] ?? '').trim()
    const ddl: string[] = []
    for (const type of types) {
      const rows = await this.query<Row>(SQL.ddl, { type, n: req.name, s: req.schema }).catch((e: DbError) => {
        throw e.code === 'ORA-31603' ? notFound() : e
      })
      ddl.push(text(rows))
    }
    // Indexes and comments are objects of their own; ORA-31608: the table has none.
    if (req.object === 'table') {
      for (const type of ['INDEX', 'COMMENT']) {
        const rows = await this.query<Row>(SQL.dependentDdl, { type, n: req.name, s: req.schema }).catch(
          (e: DbError) => {
            if (e.code === 'ORA-31608') return []
            throw e
          },
        )
        if (rows.length) ddl.push(text(rows))
      }
    }
    return ddl.join('\n\n') as IntrospectResult<R>
  }

  async close(): Promise<void> {
    await this.conn.close().catch(() => {})
  }
}

export const oracleDriver: Driver = {
  async connect(config) {
    let conn: Connection
    try {
      conn = await oracledb.getConnection({
        user: config.user,
        password: config.password,
        connectString: connectString(config),
        connectTimeout: 10,
        // Thin mode verifies the server certificate against the system CAs; this only skips the host name check.
        sslServerDNMatch: !config.sslInsecure,
      })
    } catch (e) {
      throw wrap(e)
    }
    // Oracle 23ai refuses writes in a read-only session; older versions do not know the parameter.
    if (config.readOnly) await conn.execute('alter session set read_only = true').catch(() => {})
    return new OracleSession(conn)
  },
}
