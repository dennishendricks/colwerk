import sql from 'mssql'
import { groupForeignKeys, type ForeignKeyRow } from '../../core/drivers/foreign-keys.ts'
import { bindParams, jsValue, type QueryParams } from '../../core/sql/params.ts'
import { lineStart, splitStatements } from '../../core/sql/split.ts'
import {
  AppError,
  type CellValue,
  type ColumnInfo,
  type ConnectionConfig,
  type DatabaseInfo,
  DbError,
  type Driver,
  type ExecuteOptions,
  type IndexInfo,
  type IntrospectRequest,
  type IntrospectResult,
  type QueryResult,
  type ResultColumn,
  type ResultSet,
  type RoutineInfo,
  type RowSink,
  type SchemaInfo,
  type ServerSession,
  type Session,
  type SessionAction,
  type TableInfo,
  type TransactionState,
} from '../../core/types/index.ts'
import { normalizeValue, STREAM_BATCH } from '../../core/values/model.ts'
import { ENTRA_SCOPE, entraToken, isEntra } from '../../core/drivers/entra.ts'
import { tlsOptions } from '../../core/drivers/tls.ts'
import { type ClrGeometry, clrGeometryToText } from '../../core/values/geometry.ts'

type ColumnMeta = sql.IColumnMetadata[string]

/** `batch`: the text that was sent, to turn the line number into a position (first non-blank character of the line). */
function wrap(e: unknown, batch?: string): DbError {
  if (e instanceof DbError) return e
  const err = e as { message?: string; code?: string; number?: number; lineNumber?: number; procName?: string }
  const line = err.lineNumber ? ` (line ${err.lineNumber})` : ''
  let position: number | undefined
  // Inside a procedure the line refers to the procedure's source, not to the batch.
  if (batch !== undefined && err.lineNumber && !err.procName) {
    const start = lineStart(batch, err.lineNumber)
    position = start + /^[ \t]*/.exec(batch.slice(start))![0].length
  }
  return new DbError(
    `${err.message ?? String(e)}${line}`,
    err.code ?? (err.number ? String(err.number) : undefined),
    position,
  )
}

/**
 * Sends a batch as it is, or with bound values through sp_executesql: temporary tables and SET options the batch
 * creates end with it. Strings, dates and timestamps go as nvarchar, which converts to the type it is compared with.
 */
function send(request: sql.Request, text: string, params?: QueryParams) {
  const bound = bindParams(text, 'mssql', params)
  if (!bound.values.length) return request.batch(text)
  for (const [i, v] of bound.values.entries()) {
    const type =
      v.type === 'boolean'
        ? sql.Bit
        : v.type !== 'number'
          ? sql.NVarChar(sql.MAX)
          : /^\s*-?\d+\s*$/.test(v.value ?? '')
            ? sql.BigInt
            : sql.Decimal(38, (v.value ?? '').split('.')[1]?.trim().length ?? 0)
    request.input(`p${i + 1}`, type, jsValue(v))
  }
  return request.query(bound.sql)
}

function typeName(col: ColumnMeta): string {
  const name = String((col.type as { declaration?: string }).declaration ?? '')
  if (['varchar', 'nvarchar', 'char', 'nchar', 'varbinary', 'binary'].includes(name)) {
    return `${name}(${col.length > 8000 || col.length < 0 ? 'max' : col.length})`
  }
  if (name === 'decimal' || name === 'numeric') return `${name}(${col.precision},${col.scale})`
  return name
}

// tedious delivers temporal values as Date in UTC (useUTC). Types without zone drop the trailing `Z`. Geometries
// arrive parsed by mssql and are shown as WKT.
function cell(value: unknown, type: string): CellValue {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const iso = value.toISOString()
    if (type === 'date') return iso.slice(0, 10)
    if (type === 'time') return iso.slice(11, -1)
    if (type === 'datetimeoffset') return iso
    return iso.slice(0, -1)
  }
  if ((type === 'geometry' || type === 'geography') && value) {
    const wkt = clrGeometryToText(value as ClrGeometry, type === 'geography')
    if (wkt) return wkt
  }
  // DECIMAL/NUMERIC/MONEY arrive as exact strings already (patches/tedious@*.patch).
  return normalizeValue(value)
}

// Type of sys.columns `c` with length/precision, as in the table definition.
export const COLUMN_TYPE = `
      type_name(c.user_type_id) + case
        when type_name(c.user_type_id) in ('varchar', 'char', 'varbinary', 'binary')
          then '(' + case c.max_length when -1 then 'max' else cast(c.max_length as varchar) end + ')'
        when type_name(c.user_type_id) in ('nvarchar', 'nchar')
          then '(' + case c.max_length when -1 then 'max' else cast(c.max_length / 2 as varchar) end + ')'
        when type_name(c.user_type_id) in ('decimal', 'numeric')
          then '(' + cast(c.precision as varchar) + ',' + cast(c.scale as varchar) + ')'
        else '' end`

// Ordered string aggregate of `expr` over `from` (from/where clause), as a scalar subquery. `string_agg ... within group`
// exists from SQL Server 2017 on; older servers concatenate with `for xml path` and cut off the leading separator.
const listAgg = (stringAgg: boolean, expr: string, sep: string, order: string, from: string) =>
  stringAgg
    ? `(select string_agg(${expr}, ${sep}) within group (order by ${order}) ${from})`
    : `stuff((select ${sep} + ${expr} ${from} order by ${order} for xml path(''), type).value('.', 'nvarchar(max)'), 1, len(${sep} + '.') - 1, '')`

const sqlFor = (stringAgg: boolean) => {
  const agg = (expr: string, sep: string, order: string, from: string) => listAgg(stringAgg, expr, sep, order, from)
  return {
    // Without VIEW SERVER STATE only the login's own sessions are listed.
    sessions: `
    select cast(s.session_id as varchar(10)) as id, s.login_name as [user], db_name(coalesce(r.database_id, s.database_id)) as [database],
      c.client_net_address as client, nullif(s.program_name, '') as application, coalesce(r.status, s.status) as state,
      cast(case when r.session_id is not null or s.open_transaction_count > 0 then 1 else 0 end as bit) as active,
      datediff(second, coalesce(r.start_time, s.last_request_end_time), getdate()) as seconds,
      t.text as query, r.wait_type as wait, cast(nullif(r.blocking_session_id, 0) as varchar(10)) as blocked_by
    from sys.dm_exec_sessions s
    left join sys.dm_exec_requests r on r.session_id = s.session_id
    outer apply (select top 1 client_net_address from sys.dm_exec_connections where session_id = s.session_id) c
    outer apply sys.dm_exec_sql_text(r.sql_handle) t
    where s.is_user_process = 1 and s.session_id <> @@spid
    order by s.session_id`,
    databases: `
    select name from sys.databases
    where has_dbaccess(name) = 1 and state_desc = 'ONLINE'
    order by name`,
    schemas: `
    select name from sys.schemas
    where name not in ('sys', 'INFORMATION_SCHEMA', 'guest') and schema_id < 16384
    order by name`,
    tables: `
    select o.name, case o.type when 'V' then 'view' else 'table' end as kind,
      (select sum(p.rows) from sys.partitions p
        where p.object_id = o.object_id and p.index_id in (0, 1) and o.type = 'U') as row_estimate,
      (select cast(e.value as nvarchar(max)) from sys.extended_properties e
        where e.class = 1 and e.major_id = o.object_id and e.minor_id = 0 and e.name = 'MS_Description') as comment,
      (select top 1 ps.name + ' (' + pc.name + ')' from sys.indexes i
         join sys.partition_schemes ps on ps.data_space_id = i.data_space_id
         join sys.index_columns ic on ic.object_id = i.object_id and ic.index_id = i.index_id and ic.partition_ordinal > 0
         join sys.columns pc on pc.object_id = ic.object_id and pc.column_id = ic.column_id
        where i.object_id = o.object_id and i.index_id in (0, 1)) as partitioning,
      (select i.name from sys.indexes i where i.object_id = o.object_id and i.type = 1) as clustering
    from sys.objects o where o.schema_id = schema_id(@schema) and o.type in ('U', 'V')
    order by o.name`,
    columns: `
    select c.name,
      ${COLUMN_TYPE} as type,
      c.is_nullable as nullable,
      cast(case when pk.column_id is null then 0 else 1 end as bit) as pk,
      fk.ref_schema, fk.ref_table, fk.ref_column,
      ix.idx,
      (select cast(e.value as nvarchar(max)) from sys.extended_properties e
        where e.class = 1 and e.major_id = c.object_id and e.minor_id = c.column_id and e.name = 'MS_Description') as comment
    from sys.columns c
    outer apply (
      select top 1 ic.column_id from sys.index_columns ic
      join sys.indexes i on i.object_id = ic.object_id and i.index_id = ic.index_id
      where i.is_primary_key = 1 and ic.object_id = c.object_id and ic.column_id = c.column_id) pk
    outer apply (
      select top 1 schema_name(o.schema_id) as ref_schema, o.name as ref_table, rc.name as ref_column
      from sys.foreign_key_columns f
      join sys.objects o on o.object_id = f.referenced_object_id
      join sys.columns rc on rc.object_id = f.referenced_object_id and rc.column_id = f.referenced_column_id
      where f.parent_object_id = c.object_id and f.parent_column_id = c.column_id) fk
    outer apply (
      select ${agg(
        'i.name',
        'char(10)',
        'i.name',
        `
      from sys.index_columns ic
      join sys.indexes i on i.object_id = ic.object_id and i.index_id = ic.index_id
      where ic.object_id = c.object_id and ic.column_id = c.column_id
        and i.is_primary_key = 0 and i.name is not null`,
      )} as idx) ix
    where c.object_id = object_id(quotename(@schema) + '.' + quotename(@table))
    order by c.column_id`,
    indexes: `
    select i.name, i.is_unique as [unique], i.is_primary_key as [primary],
      ${agg(
        'c.name',
        'char(10)',
        'ic.key_ordinal',
        `
         from sys.index_columns ic join sys.columns c on c.object_id = ic.object_id and c.column_id = ic.column_id
        where ic.object_id = i.object_id and ic.index_id = i.index_id and ic.key_ordinal > 0`,
      )} as cols
    from sys.indexes i
    where i.object_id = object_id(quotename(@schema) + '.' + quotename(@table)) and i.type > 0 and i.is_hypothetical = 0
    order by i.is_primary_key desc, i.name`,
    foreignKeys: `
    select f.name, schema_name(p.schema_id) as [schema], p.name as [table], pc.name as col,
      schema_name(r.schema_id) as ref_schema, r.name as ref_table, rc.name as ref_col
    from sys.foreign_keys f
    join sys.objects p on p.object_id = f.parent_object_id
    join sys.objects r on r.object_id = f.referenced_object_id
    join sys.foreign_key_columns fc on fc.constraint_object_id = f.object_id
    join sys.columns pc on pc.object_id = fc.parent_object_id and pc.column_id = fc.parent_column_id
    join sys.columns rc on rc.object_id = fc.referenced_object_id and rc.column_id = fc.referenced_column_id
    where (p.schema_id = schema_id(@schema) and (@table is null or p.name = @table))
       or (r.schema_id = schema_id(@schema) and (@table is null or r.name = @table))
    order by 2, 3, f.name, fc.constraint_column_id`,
    routines: `
    select name, case type when 'P' then 'procedure' else 'function' end as kind from sys.objects
    where schema_id = schema_id(@schema) and type in ('FN', 'IF', 'TF', 'P') and is_ms_shipped = 0
    order by name`,
    sequences: `select name from sys.sequences where schema_id = schema_id(@schema) order by name`,
    triggers: `
    select t.name, o.name as [table],
      case t.is_instead_of_trigger when 1 then 'INSTEAD OF ' else 'AFTER ' end
        + ${agg('e.type_desc', `' OR '`, 'e.type', 'from sys.trigger_events e where e.object_id = t.object_id')} as event
    from sys.triggers t join sys.objects o on o.object_id = t.parent_id
    where o.schema_id = schema_id(@schema) and (@table is null or o.name = @table)
    order by 2, 1`,
    // Alias types with their base type, table types and CLR types.
    types: `
    select c.name, null as labels,
      case when c.is_table_type = 1 then 'table type' when c.is_assembly_type = 1 then 'CLR type'
        else ${COLUMN_TYPE.replaceAll('user_type_id', 'system_type_id')} end as definition
    from sys.types c where c.is_user_defined = 1 and c.schema_id = schema_id(@schema)
    order by c.name`,
    checks: `
    select name, definition as expression from sys.check_constraints
    where parent_object_id = object_id(quotename(@schema) + '.' + quotename(@table))
    order by name`,
    definition: `select object_definition(object_id(quotename(@schema) + '.' + quotename(@name))) as ddl`,
    // SQL Server has no built-in table DDL: columns, key/foreign key/check constraints, then the other indexes.
    // Aggregates must not contain subqueries, so column lists are built in `cross apply` first.
    tableDdl: `
    declare @id int = object_id(quotename(@schema) + '.' + quotename(@name), 'U');
    declare @table nvarchar(max) = quotename(@schema) + '.' + quotename(@name);
    select 'create table ' + @table + ' (' + char(10) + ${agg(
      `cast('    ' + line as nvarchar(max))`,
      `',' + char(10)`,
      'grp, ord',
      `from (
          select 0 as grp, c.column_id as ord, quotename(c.name) + ' ' + ${COLUMN_TYPE}
            + case when ic.object_id is not null
                then ' identity(' + cast(ic.seed_value as varchar) + ', ' + cast(ic.increment_value as varchar) + ')' else '' end
            + case when c.is_nullable = 0 then ' not null' else '' end
            + coalesce(' default ' + d.definition, '') as line
          from sys.columns c
          left join sys.identity_columns ic on ic.object_id = c.object_id and ic.column_id = c.column_id
          left join sys.default_constraints d on d.object_id = c.default_object_id
          where c.object_id = @id
          union all
          select 1, case k.type when 'PK' then 0 else 1 end, 'constraint ' + quotename(k.name) + case k.type when 'PK' then ' primary key' else ' unique' end
            + ' (' + cols.list + ')'
          from sys.key_constraints k
          cross apply (select ${agg(
            'quotename(c.name)',
            `', '`,
            'ic.key_ordinal',
            `
            from sys.index_columns ic join sys.columns c on c.object_id = ic.object_id and c.column_id = ic.column_id
            where ic.object_id = k.parent_object_id and ic.index_id = k.unique_index_id`,
          )} as list) cols
          where k.parent_object_id = @id
          union all
          select 2, 0, 'constraint ' + quotename(f.name) + ' foreign key (' + cols.list + ') references '
            + quotename(schema_name(r.schema_id)) + '.' + quotename(r.name) + ' (' + cols.refs + ')'
          from sys.foreign_keys f
          join sys.objects r on r.object_id = f.referenced_object_id
          cross apply (select ${agg(
            'quotename(c.name)',
            `', '`,
            'fc.constraint_column_id',
            `
            from sys.foreign_key_columns fc
            join sys.columns c on c.object_id = fc.parent_object_id and c.column_id = fc.parent_column_id
            where fc.constraint_object_id = f.object_id`,
          )} as list,
              ${agg(
                'quotename(rc.name)',
                `', '`,
                'fc.constraint_column_id',
                `
            from sys.foreign_key_columns fc
            join sys.columns rc on rc.object_id = fc.referenced_object_id and rc.column_id = fc.referenced_column_id
            where fc.constraint_object_id = f.object_id`,
              )} as refs) cols
          where f.parent_object_id = @id
          union all
          select 3, 0, 'constraint ' + quotename(ch.name) + ' check ' + ch.definition
          from sys.check_constraints ch where ch.parent_object_id = @id
        ) lines`,
    )} + char(10) + ');'
      + coalesce(${agg(
        `cast(char(10) + char(10) + 'create ' + case when i.is_unique = 1 then 'unique ' else '' end
            + 'index ' + quotename(i.name) + ' on ' + @table + ' (' + cols.list + ');' as nvarchar(max))`,
        `''`,
        'i.name',
        `
          from sys.indexes i
          cross apply (select ${agg(
            'quotename(c.name)',
            `', '`,
            'ic.key_ordinal',
            `
            from sys.index_columns ic join sys.columns c on c.object_id = ic.object_id and c.column_id = ic.column_id
            where ic.object_id = i.object_id and ic.index_id = i.index_id and ic.key_ordinal > 0`,
          )} as list) cols
          where i.object_id = @id and i.type > 0 and i.is_hypothetical = 0
            and i.is_primary_key = 0 and i.is_unique_constraint = 0`,
      )}, '') as ddl
    where @id is not null`,
  }
}

// Fails on servers before SQL Server 2017. Probed instead of comparing versions: Azure SQL Database reports 12.x.
const STRING_AGG_PROBE = `select string_agg(x, ',') within group (order by x) as v from (values ('a')) t(x)`

class MssqlSession implements Session {
  private current: sql.Request | null = null
  private stopReason: 'limit' | 'cancel' | null = null
  private SQL: ReturnType<typeof sqlFor>

  constructor(
    private pool: sql.ConnectionPool,
    stringAgg: boolean,
    private connection: { lost: boolean },
  ) {
    this.SQL = sqlFor(stringAgg)
  }

  /**
   * A request on the session's connection. The pool would silently replace a connection that ended with a new one,
   * losing temp tables, SET options and an open transaction, so after that every request fails as a lost connection.
   */
  private request(): sql.Request {
    if (this.connection.lost) throw new DbError('The connection to the database was lost', 'ECONNCLOSED')
    return new sql.Request(this.pool)
  }

  // `GO` is a client-side separator: the batches are sent one after another (variables do not survive a `GO`).
  async execute(text: string, { rowLimit, params }: ExecuteOptions): Promise<QueryResult> {
    const started = performance.now()
    this.stopReason = null
    const batches = splitStatements(text, 'mssql', { semicolons: false })
    const resultSets: ResultSet[] = []
    let affectedRows: number | undefined
    for (const [i, { from, to }] of batches.entries()) {
      try {
        const n = await this.runBatch(
          text.slice(from, to),
          rowLimit,
          resultSets,
          batches.length === 1 ? from : undefined,
          params,
        )
        if (n !== undefined) affectedRows = (affectedRows ?? 0) + n
      } catch (e) {
        const err = wrap(e)
        if (err.position !== undefined) err.position += from
        if (batches.length > 1) err.message = `Batch ${i + 1}: ${err.message}`
        throw err
      }
    }
    return {
      resultSets,
      affectedRows: resultSets.length ? undefined : affectedRows,
      durationMs: performance.now() - started,
    }
  }

  /** Runs one batch, appends its result sets and resolves with the affected rows. */
  private runBatch(
    text: string,
    rowLimit: number,
    resultSets: ResultSet[],
    /** Offset of the batch in the script, when it is the only batch: then a single statement is located. */
    offset?: number,
    params?: QueryParams,
  ): Promise<number | undefined> {
    if (this.stopReason === 'cancel') {
      return Promise.reject(new AppError('cancelled', 'Query was cancelled', { code: 'ECANCEL' }))
    }
    const request = this.request()
    request.stream = true
    request.arrayRowMode = true
    this.current = request
    this.stopReason = null
    // Cancelling would also drop the statements after the truncated one, so batches with several
    // statements read the rest and discard it. Statements are counted at `;`, which is optional in T-SQL.
    const ranges = splitStatements(text, 'mssql')
    const single = ranges.length <= 1
    const sets: { columns: ResultColumn[]; rows: unknown[][]; truncated: boolean }[] = []
    let affectedRows: number | undefined
    let error: unknown

    return new Promise<number | undefined>((resolve, reject) => {
      request.on('recordset', (cols: ColumnMeta[]) => {
        sets.push({ columns: cols.map((c) => ({ name: c.name, type: typeName(c) })), rows: [], truncated: false })
      })
      request.on('row', (row: unknown[]) => {
        const set = sets.at(-1)!
        if (set.rows.length < rowLimit) {
          set.rows.push(row)
        } else if (!set.truncated) {
          set.truncated = true
          if (!single) return
          this.stopReason = 'limit'
          request.cancel()
        }
      })
      request.on('rowsaffected', (n: number) => (affectedRows = (affectedRows ?? 0) + n))
      request.on('error', (e: { code?: string }) => {
        if (e.code === 'ECANCEL' && this.stopReason === 'limit') return
        error ??= e.code === 'ECANCEL' ? new AppError('cancelled', 'Query was cancelled', { code: 'ECANCEL' }) : e
      })
      request.on('done', () => {
        this.current = null
        if (error) return reject(wrap(error, text))
        for (const s of sets) {
          const range = single && offset !== undefined ? ranges[0] : undefined
          resultSets.push({
            ...s,
            rows: s.rows.map((r) => r.map((v, i) => cell(v, s.columns[i]!.type))),
            ...(range && { statement: { from: offset! + range.from, to: offset! + range.to } }),
          })
        }
        resolve(affectedRows)
      })
      send(request, text, params)
    })
  }

  stream(text: string, sink: RowSink, params?: QueryParams): Promise<void> {
    const request = this.request()
    request.stream = true
    request.arrayRowMode = true
    this.current = request
    this.stopReason = null
    let types: string[] | undefined
    let active = false
    let batch: unknown[][] = []
    let pending: Promise<void> = Promise.resolve()
    let failed: unknown
    let error: unknown

    // Pauses the request until the sink has taken the batch; a failing sink cancels the request.
    const flush = () => {
      if (!batch.length || failed) return
      const rows = batch.map((r) => r.map((v, i) => cell(v, types![i]!)))
      batch = []
      request.pause()
      pending = sink.rows(rows).then(
        () => void request.resume(),
        (e) => {
          failed = e
          request.resume()
          request.cancel()
        },
      )
    }

    return new Promise<void>((resolve, reject) => {
      request.on('recordset', (cols: ColumnMeta[]) => {
        flush()
        // Only the first result set is streamed; later ones are drained.
        active = !types
        if (!active) return
        const columns = cols.map((c) => ({ name: c.name, type: typeName(c) }))
        types = columns.map((c) => c.type)
        sink.columns(columns)
      })
      request.on('row', (row: unknown[]) => {
        if (!active || failed) return
        batch.push(row)
        if (batch.length >= STREAM_BATCH) flush()
      })
      request.on('error', (e: { code?: string }) => {
        error ??= e.code === 'ECANCEL' ? new AppError('cancelled', 'Query was cancelled', { code: 'ECANCEL' }) : e
      })
      request.on('done', async () => {
        flush()
        await pending
        this.current = null
        if (failed) reject(failed)
        else if (error) reject(wrap(error))
        else resolve()
      })
      send(request, text, params)
    })
  }

  // Also between two batches, when no request is running: the next batch is not started.
  async cancel(): Promise<void> {
    this.stopReason = 'cancel'
    this.current?.cancel()
  }

  async sessions(): Promise<ServerSession[]> {
    try {
      const { recordset } = await this.request().query<ServerSession & { blocked_by: string | null }>(this.SQL.sessions)
      return recordset.map(({ blocked_by, ...r }) => ({ ...r, blockedBy: blocked_by ? [blocked_by] : [] }))
    } catch (e) {
      throw wrap(e)
    }
  }

  // T-SQL cannot cancel another session's request: `KILL` ends the session.
  async stopSession(id: string, action: SessionAction): Promise<void> {
    if (action === 'cancel') {
      throw new AppError('sessionActionUnsupported', 'SQL Server can only terminate sessions.')
    }
    if (!/^\d+$/.test(id)) throw new AppError('sessionNotFound', `Session ${id} not found`)
    try {
      await this.request().batch(`kill ${Number(id)}`)
    } catch (e) {
      throw wrap(e)
    }
  }

  // XACT_STATE() is -1 for a doomed transaction that can only be rolled back.
  async transactionState(): Promise<TransactionState | undefined> {
    const { recordset } = await this.request().query<{ state: number }>('select xact_state() as state')
    return ({ [-1]: 'failed', 0: 'idle', 1: 'open' } as const)[recordset[0]!.state as -1 | 0 | 1]
  }

  async introspect<R extends IntrospectRequest>(req: R): Promise<IntrospectResult<R>> {
    const SQL = this.SQL
    try {
      const request = this.request()
      if (req.kind === 'databases') {
        return [...(await request.query<DatabaseInfo>(SQL.databases)).recordset] as IntrospectResult<R>
      }
      if (req.kind === 'schemas') {
        return [...(await request.query<SchemaInfo>(SQL.schemas)).recordset] as IntrospectResult<R>
      }
      request.input('schema', sql.NVarChar, req.schema)
      if (req.kind === 'tables') {
        // sum() of bigint arrives as string.
        const { recordset } = await request.query<
          Omit<TableInfo, 'schema' | 'rowEstimate'> & { row_estimate: string | null }
        >(SQL.tables)
        return recordset.map(({ row_estimate, ...r }): TableInfo => ({
          schema: req.schema,
          ...r,
          rowEstimate: row_estimate === null ? null : Number(row_estimate),
        })) as IntrospectResult<R>
      }
      if (req.kind === 'routines') {
        return [...(await request.query<RoutineInfo>(SQL.routines)).recordset] as IntrospectResult<R>
      }
      if (req.kind === 'ddl') {
        request.input('name', sql.NVarChar, req.name)
        const { recordset } = await request.query<{ ddl: string | null }>(
          req.object === 'table' ? SQL.tableDdl : SQL.definition,
        )
        // Null for missing objects and for definitions created `with encryption`.
        const ddl = recordset[0]?.ddl
        if (!ddl) {
          throw new AppError('definitionUnavailable', `Definition of ${req.schema}.${req.name} not available`, {
            params: { name: `${req.schema}.${req.name}` },
          })
        }
        return ddl.trim() as IntrospectResult<R>
      }
      if (req.kind === 'sequences' || req.kind === 'types') {
        return [...(await request.query(SQL[req.kind])).recordset] as IntrospectResult<R>
      }
      if (req.kind === 'triggers') {
        request.input('table', sql.NVarChar, req.table ?? null)
        return [...(await request.query(SQL.triggers)).recordset] as IntrospectResult<R>
      }
      if (req.kind === 'foreignKeys') {
        request.input('table', sql.NVarChar, req.table ?? null)
        const { recordset } = await request.query<ForeignKeyRow>(SQL.foreignKeys)
        return groupForeignKeys(recordset) as IntrospectResult<R>
      }
      request.input('table', sql.NVarChar, req.table)
      if (req.kind === 'checks') return [...(await request.query(SQL.checks)).recordset] as IntrospectResult<R>
      if (req.kind === 'indexes') {
        const { recordset } = await request.query(SQL.indexes)
        return recordset.map((r): IndexInfo => ({
          name: r.name,
          columns: r.cols ? String(r.cols).split('\n') : [],
          unique: r.unique,
          primary: r.primary,
        })) as IntrospectResult<R>
      }
      const { recordset } = await request.query(SQL.columns)
      return recordset.map((r): ColumnInfo => ({
        name: r.name,
        type: r.type,
        nullable: r.nullable,
        primaryKey: r.pk,
        references: r.ref_table ? { schema: r.ref_schema, table: r.ref_table, column: r.ref_column } : undefined,
        indexes: r.idx ? String(r.idx).split('\n') : [],
        comment: r.comment,
      })) as IntrospectResult<R>
    } catch (e) {
      throw wrap(e)
    }
  }

  async close(): Promise<void> {
    await this.pool.close().catch(() => {})
  }
}

export const mssqlDriver: Driver = {
  async connect(config: ConnectionConfig) {
    const tls = await tlsOptions(config)
    // Fetched before connecting: the browser login takes longer than the connection timeout.
    const token = isEntra(config) ? await entraToken(config, ENTRA_SCOPE.mssql) : undefined
    // A pool of exactly one long-lived connection: session state (temp tables, transactions) survives between calls.
    const connection = { lost: false, watch: false }
    const pool = new sql.ConnectionPool({
      server: config.host ?? 'localhost',
      port: config.instanceName ? undefined : (config.port ?? 1433),
      database: config.database,
      user: config.user,
      password: config.password,
      domain: config.auth === 'windows' ? (config.domain ?? '') : undefined,
      authentication: token ? { type: 'azure-active-directory-access-token', options: { token } } : undefined,
      connectionTimeout: 10_000,
      requestTimeout: 0,
      options: {
        encrypt: tls ? (config.sslStrict ? 'strict' : true) : false,
        trustServerCertificate: tls ? !tls.rejectUnauthorized : false,
        cryptoCredentialsDetails: tls?.ca ? { ca: tls.ca } : undefined,
        serverName: tls ? config.sslServerName : undefined,
        instanceName: config.instanceName,
        readOnlyIntent: config.readOnlyIntent,
        multiSubnetFailover: config.multiSubnetFailover,
        maxRetriesOnTransientErrors: config.connectRetries,
        language: config.language,
        dateFormat: config.dateFormat,
        appName: 'colwerk',
      },
      pool: { min: 1, max: 1, idleTimeoutMillis: 2_147_483_647 },
      // The session's connection is the first one after `connect()`, which opens and closes a test connection of its
      // own; one that the pool opens later in its place does not belong to the session (see MssqlSession.request).
      beforeConnect: (conn) => {
        if (!connection.watch) return
        connection.watch = false
        conn.on('end', () => (connection.lost = true))
      },
    })
    // An idle connection may be dropped by the server; surface it on the next call instead of crashing.
    pool.on('error', () => {})
    try {
      await pool.connect()
      connection.watch = true
      const stringAgg = await pool
        .request()
        .query(STRING_AGG_PROBE)
        .then(
          () => true,
          () => false,
        )
      return new MssqlSession(pool, stringAgg, connection)
    } catch (e) {
      await pool.close().catch(() => {})
      throw wrap(e)
    }
  },
}
