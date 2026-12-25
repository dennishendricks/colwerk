// DuckDB through its C API (./native.ts): sessions on a database file or a shared in-memory database, catalog queries
import { type BoundStatement, bindParams, jsValue, type QueryParam, type QueryParams } from '../../core/sql/params.ts'
import { runScript } from '../../core/drivers/script.ts'
import { lineStart, splitStatements } from '../../core/sql/split.ts'
import {
  AppError,
  type Catalog,
  type CellValue,
  type ColumnInfo,
  type ConnectionConfig,
  type DatabaseInfo,
  DbError,
  type Driver,
  type ExecuteOptions,
  type FileTarget,
  type ForeignKeyInfo,
  type IndexInfo,
  type QueryResult,
  type RoutineInfo,
  type RowSink,
  type SchemaInfo,
  type Session,
  type TableInfo,
  type TransactionState,
} from '../../core/types/index.ts'
import { connect, type Connection } from './native.ts'
import { copySql } from './copy.ts'
import { duckdbSql } from './dialect.ts'

function wrap(e: unknown): DbError {
  const message = e instanceof Error ? e.message : String(e)
  // `cancel` interrupts the connection; DuckDB has no statement timeout of its own that would raise this.
  if (message.startsWith('INTERRUPT Error')) return new AppError('cancelled', 'Query was cancelled')
  return e instanceof DbError ? e : new DbError(message)
}

/** The error of a statement, located in its `sql` from DuckDB's context lines. */
function located(e: unknown, { sql }: BoundStatement): DbError {
  const err = wrap(e)
  const at = errorPosition(sql, err.message)
  if (at !== undefined) err.position = at
  return err
}

/**
 * Error position within `sql` from DuckDB's context lines ("LINE 2: <line>" and a caret below it;
 * long lines are cut with "..."). The caret is off to the left on lines with non-ASCII characters,
 * so a syntax error snaps to its token ("at or near "x"") at or after the caret.
 */
function errorPosition(sql: string, message: string): number | undefined {
  const m = /^(LINE (\d+): )(.*)\n( *)\^/m.exec(message)
  if (!m) return undefined
  const [, prefix = '', line, shown = '', caret = ''] = m
  const start = lineStart(sql, Number(line))
  const end = sql.indexOf('\n', start)
  const text = sql.slice(start, end === -1 ? undefined : end)
  let col = caret.length - prefix.length
  if (shown.startsWith('...')) col += text.indexOf(shown.slice(3).replace(/\.\.\.$/, '')) - 3
  const token = /at or near "(.*)"/.exec(message)?.[1]
  const snapped = token ? text.indexOf(token, col) : -1
  return start + (snapped === -1 ? col : snapped)
}

/** A bound value with its type: DuckDB cannot pick an operator for `? + 1` with a VARCHAR. */
function duckdbValue(p: QueryParam) {
  const value = jsValue(p)
  return typeof value === 'number' && Number.isInteger(value) ? BigInt(value) : value
}

const SQL = {
  schemas: `
    select schema_name as name from duckdb_schemas()
    where database_name = current_database() and schema_name not in ('information_schema', 'pg_catalog')
    order by 1`,
  tables: `
    select table_name as name, 'table' as kind, estimated_size as row_estimate, comment from duckdb_tables()
      where database_name = current_database() and schema_name = $1
    union all
    select view_name, 'view', null, comment from duckdb_views()
      where database_name = current_database() and schema_name = $1 and not internal
    order by 1`,
  columns: `
    select column_name as name, data_type as type, is_nullable as nullable, comment from duckdb_columns()
    where database_name = current_database() and schema_name = $1 and table_name = $2
    order by column_index`,
  constraints: `
    select constraint_type as type, constraint_name as name, constraint_column_names as cols,
           referenced_table as ref_table, referenced_column_names as ref_cols
    from duckdb_constraints()
    where database_name = current_database() and schema_name = $1 and table_name = $2
      and constraint_type in ('PRIMARY KEY', 'FOREIGN KEY', 'UNIQUE')`,
  indexes: `
    select index_name as name, expressions, is_unique from duckdb_indexes()
    where database_name = current_database() and schema_name = $1 and table_name = $2`,
  // duckdb_constraints() has no referenced schema; DuckDB only allows FKs within one schema.
  foreignKeys: `
    select constraint_name as name, table_name as "table", constraint_column_names as columns,
           referenced_table as "refTable", referenced_column_names as "refColumns"
    from duckdb_constraints()
    where database_name = current_database() and schema_name = $1 and constraint_type = 'FOREIGN KEY'
      and referenced_table is not null
    order by table_name, constraint_name`,
  // User-defined macros only; built-in functions are `internal`.
  routines: `
    select distinct function_name as name, 'function' as kind from duckdb_functions()
    where database_name = current_database() and schema_name = $1 and not internal
    order by 1`,
  sequences: `
    select sequence_name as name from duckdb_sequences()
    where database_name = current_database() and schema_name = $1
    order by 1`,
  // duckdb_types() has the labels of enums but not the fields of structs: other types show their logical type.
  types: `
    select type_name as name, labels, case when labels is null then logical_type end as definition from duckdb_types()
    where database_name = current_database() and schema_name = $1 and not internal
    order by 1`,
  checks: `
    select constraint_name as name, expression from duckdb_constraints()
    where database_name = current_database() and schema_name = $1 and table_name = $2 and constraint_type = 'CHECK'
    order by 1`,
  tableDdl: `
    select sql from (
      select 0 as ord, sql from duckdb_tables()
        where database_name = current_database() and schema_name = $1 and table_name = $2
      union all
      select 1, sql from duckdb_indexes()
        where database_name = current_database() and schema_name = $1 and table_name = $2
    ) order by ord, sql`,
  viewDdl: `
    select sql from duckdb_views()
    where database_name = current_database() and schema_name = $1 and view_name = $2`,
  routineDdl: `
    select function_type as type, parameters, macro_definition as definition from duckdb_functions()
    where database_name = current_database() and schema_name = $1 and function_name = $2 and not internal`,
}

const ident = (name: string) => duckdbSql.quoteIdent(name)

export class DuckDBSession implements Session {
  // Statements run one after another: a new statement on the connection invalidates a streaming result,
  // and the connection may only be closed once no native call uses it anymore.
  private queue: Promise<unknown> = Promise.resolve()

  constructor(protected conn: Connection) {}

  protected serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn)
    this.queue = run.catch(() => {})
    return run
  }

  // Scripts run statement by statement, so every result set is returned and limited on its own.
  execute(sql: string, { rowLimit, params }: ExecuteOptions): Promise<QueryResult> {
    return this.serial(() =>
      runScript(sql, 'duckdb', { rowLimit, params, wrap: located }, async (bound, statement) => {
        const result = await this.conn.query(bound.sql, bound.values.map(duckdbValue))
        try {
          const affectedRows = result.rowsChanged || undefined
          // DML reports its count as a single column `Count`, DDL returns nothing; only queries become result sets.
          if (!result.isQuery) return { resultSets: [], affectedRows }
          const rows: CellValue[][] = []
          for (let chunk; rows.length <= rowLimit && (chunk = await result.next());) rows.push(...chunk)
          return { resultSets: [{ columns: result.columns, rows, statement }], affectedRows }
        } finally {
          result.close()
        }
      }),
    )
  }

  stream(sql: string, sink: RowSink, params?: QueryParams): Promise<void> {
    return this.serial(async () => {
      try {
        const bound = bindParams(sql, 'duckdb', params)
        const result = await this.conn.query(bound.sql, bound.values.map(duckdbValue))
        try {
          sink.columns(result.columns)
          for (let chunk; (chunk = await result.next());) if ((await sink.rows(chunk)) === false) break
        } finally {
          result.close()
        }
      } catch (e) {
        throw wrap(e)
      }
    })
  }

  exportFile(sql: string, target: FileTarget, params?: QueryParams): Promise<boolean> {
    return this.serial(async () => {
      const [range, ...others] = splitStatements(sql, 'duckdb')
      if (!range || others.length) return false
      const bound = bindParams(sql.slice(range.from, range.to), 'duckdb', params)
      let copy: string | undefined
      try {
        copy = copySql(bound.sql, await this.conn.columns(bound.sql), target)
        // Not every statement with a result can be copied (e.g. EXPLAIN).
        if (copy) await this.conn.columns(copy)
      } catch {
        // Streaming the statement reports its error in the statement as the user wrote it.
        return false
      }
      if (!copy) return false
      try {
        const result = await this.conn.query(copy, bound.values.map(duckdbValue))
        try {
          while (await result.next());
        } finally {
          result.close()
        }
        return true
      } catch (e) {
        const err = wrap(e)
        // DuckDB's context lines show the COPY statement, not the user's.
        err.message = err.message.replace(/\n+LINE \d+: .*$/s, '')
        throw err
      }
    })
  }

  progress(): number | undefined {
    return this.conn.progress()
  }

  async cancel(): Promise<void> {
    this.conn.interrupt()
  }

  // The C API does not expose the transaction state. Outside a transaction every statement gets a new
  // transaction id; after a failed statement in a transaction every statement fails until ROLLBACK.
  async transactionState(): Promise<TransactionState | undefined> {
    const id = async () => (await this.rows<{ id: string }>('select txid_current() as id'))[0]!.id
    try {
      return (await id()) === (await id()) ? 'open' : 'idle'
    } catch (e) {
      if (wrap(e).message.includes('Current transaction is aborted')) return 'failed'
      throw e
    }
  }

  /** Not readonly: the lakehouses (engines/lakehouse) build theirs on this one. */
  catalog: Catalog = {
    // No switching between databases (supportsDatabases is false): only the opened one.
    databases: () => this.rows<DatabaseInfo>('select current_database() as name'),
    schemas: () => this.rows<SchemaInfo>(SQL.schemas),
    tables: async (schema) => {
      const tables = await this.rows<{
        name: string
        kind: TableInfo['kind']
        row_estimate: string | null
        comment: string | null
      }>(SQL.tables, [schema])
      return tables.map(({ row_estimate, ...t }): TableInfo => ({
        schema,
        ...t,
        rowEstimate: row_estimate === null ? null : Number(row_estimate),
        partitioning: null,
        clustering: null,
      }))
    },
    columns: async (schema, table) => {
      const params = [schema, table]
      const [columns, constraints, indexes] = await Promise.all([
        this.rows<{ name: string; type: string; nullable: boolean; comment: string | null }>(SQL.columns, params),
        this.rows<{ type: string; name: string; cols: string[]; ref_table: string | null; ref_cols: string[] }>(
          SQL.constraints,
          params,
        ),
        this.rows<{ name: string; expressions: string }>(SQL.indexes, params),
      ])
      return columns.map((c): ColumnInfo => {
        const fk = constraints.find((k) => k.type === 'FOREIGN KEY' && k.cols.includes(c.name))
        const refColumn = fk?.ref_table ? fk.ref_cols[fk.cols.indexOf(c.name)] : undefined
        return {
          ...c,
          primaryKey: constraints.some((k) => k.type === 'PRIMARY KEY' && k.cols.includes(c.name)),
          // duckdb_constraints() has no referenced schema; DuckDB only allows FKs within one schema.
          references: fk?.ref_table && refColumn ? { schema, table: fk.ref_table, column: refColumn } : undefined,
          indexes: [
            ...constraints.filter((k) => k.type === 'UNIQUE' && k.cols.includes(c.name)).map((k) => k.name),
            // `expressions` looks like "[col_a, col_b]"; expression indexes simply don't match a column.
            ...indexes.filter((i) => i.expressions.slice(1, -1).split(', ').includes(c.name)).map((i) => i.name),
          ].sort(),
        }
      })
    },
    indexes: async (schema, table) => {
      const params = [schema, table]
      const [constraints, indexes] = await Promise.all([
        this.rows<{ type: string; name: string; cols: string[] }>(SQL.constraints, params),
        this.rows<{ name: string; expressions: string; is_unique: boolean }>(SQL.indexes, params),
      ])
      // Primary keys and unique constraints are not listed in duckdb_indexes().
      return [
        ...constraints
          .filter((k) => k.type !== 'FOREIGN KEY')
          .sort((a, b) => Number(b.type === 'PRIMARY KEY') - Number(a.type === 'PRIMARY KEY'))
          .map((k): IndexInfo => ({
            name: k.name,
            columns: k.cols,
            unique: true,
            primary: k.type === 'PRIMARY KEY',
          })),
        ...indexes.map((i): IndexInfo => ({
          name: i.name,
          columns: i.expressions.slice(1, -1).split(', '),
          unique: i.is_unique,
          primary: false,
        })),
      ]
    },
    routines: (schema) => this.rows<RoutineInfo>(SQL.routines, [schema]),
    foreignKeys: async (schema, table) => {
      const keys = await this.rows<Omit<ForeignKeyInfo, 'schema' | 'refSchema'>>(SQL.foreignKeys, [schema])
      return keys
        .filter((k) => !table || k.table === table || k.refTable === table)
        .map((k): ForeignKeyInfo => ({ ...k, schema, refSchema: schema }))
    },
    ddl: async (schema, name, object) => {
      const params = [schema, name]
      let ddl: string[]
      if (object === 'routine') {
        // Macros are stored as their body only; overloads appear as separate rows.
        const macros = await this.rows<{ type: string; parameters: string[]; definition: string }>(
          SQL.routineDdl,
          params,
        )
        ddl = macros.map(
          (m) =>
            `create macro ${ident(schema)}.${ident(name)}(${m.parameters.join(', ')}) as ${
              m.type === 'table_macro' ? 'table ' : ''
            }${m.definition};`,
        )
      } else {
        ddl = (await this.rows<{ sql: string }>(object === 'table' ? SQL.tableDdl : SQL.viewDdl, params)).map(
          (r) => r.sql,
        )
      }
      return ddl.length ? ddl.join('\n\n') : undefined
    },
    sequences: (schema) => this.rows(SQL.sequences, [schema]),
    types: (schema) => this.rows(SQL.types, [schema]),
    checks: (schema, table) => this.rows(SQL.checks, [schema, table]),
    wrap,
  }

  // Interrupts a running statement (e.g. when its tab is closed) and closes once it has ended.
  async close(): Promise<void> {
    this.conn.interrupt()
    await this.serial(async () => this.conn.close())
  }

  protected rows<T>(sql: string, params: string[] = []): Promise<T[]> {
    return this.serial(async () => {
      const result = await this.conn.query(sql, params)
      try {
        const rows: T[] = []
        for (let chunk; (chunk = await result.next());) {
          for (const row of chunk) rows.push(Object.fromEntries(result.columns.map((c, i) => [c.name, row[i]])) as T)
        }
        return rows
      } finally {
        result.close()
      }
    })
  }
}

export const duckdbDriver: Driver = {
  async connect(config: ConnectionConfig) {
    try {
      // Named in-memory databases keep one shared database per connection across all its sessions.
      const memory = !config.file || config.file === ':memory:'
      const path = memory ? `:memory:${config.id}` : config.file!
      // An in-memory database cannot be opened read-only; the workbench refuses writes to it.
      return new DuckDBSession(
        await connect(path, !!config.readOnly && !memory, !!config.v1Storage, !!config.mcpSandbox),
      )
    } catch (e) {
      throw wrap(e)
    }
  },
}
