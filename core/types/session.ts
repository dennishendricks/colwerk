// The driver contract: a driver opens sessions, a session runs statements, streams, introspects and monitors
import type { ConnectionConfig } from './connection.ts'
import type { SessionAction } from './engine.ts'
import type { Catalog } from './introspection.ts'
import type { CellValue, ExecuteOptions, QueryResult, ResultColumn, TransactionState } from './results.ts'
import type { QueryParams } from '../sql/params.ts'
import type { Compression } from '../transfer/file-formats.ts'
import type { CsvOptions } from '../values/model.ts'

/** A session (ClickHouse: a running query) of the database server, as shown by the session monitor. */
export interface ServerSession {
  /** Postgres pid, MySQL processlist id, SQL Server session_id, ClickHouse query_id. */
  id: string
  user: string | null
  database: string | null
  /** Client address. */
  client: string | null
  application: string | null
  /** The engine's state, e.g. `active`, `idle in transaction`, `Query: Sending data`, `suspended`. */
  state: string | null
  /** Runs a statement or holds an open transaction; idle sessions are hidden by default. */
  active: boolean
  /** Seconds in the current state (the statement's runtime while active); null if unknown. */
  seconds: number | null
  query: string | null
  /** What the session waits for, e.g. `Lock: transactionid` or `LCK_M_X`. */
  wait: string | null
  /** Sessions holding the locks this one waits for. */
  blockedBy: string[]
}

/**
 * Receives a streamed result. `rows` is awaited (backpressure); if it resolves to `false` the sink has enough and the
 * driver stops reading, the stream then ends without an error; if it rejects, the statement is aborted.
 */
export interface RowSink {
  columns(columns: ResultColumn[]): void
  rows(rows: CellValue[][]): Promise<boolean | void>
}

/** A file a driver writes itself (`Session.exportFile`). */
export type FileTarget = { path: string } & (
  { format: 'csv'; csv: CsvOptions; compression?: Compression } | { format: 'parquet' }
)

/** One dedicated database connection. */
export interface Session {
  execute(sql: string, options: ExecuteOptions): Promise<QueryResult>
  /** Streams every row of the first result set to `sink`, without row limit; `params` as in `ExecuteOptions`. */
  stream(sql: string, sink: RowSink, params?: QueryParams): Promise<void>
  /**
   * Writes the full result of a single read-only statement to a file, for engines that can without handing over the
   * rows; the file is the one an export of the streamed rows would be. False if this result or target needs that export.
   */
  exportFile?(sql: string, target: FileTarget, params?: QueryParams): Promise<boolean>
  /** The part (0 to 1) of its source the running `stream` has read, for drivers that can tell. */
  progress?(): number | undefined
  /** Aborts the statement currently running in this session (no-op if idle). */
  cancel(): Promise<void>
  /** Whether the session is inside a transaction; undefined if the driver cannot tell. Called between statements only. */
  transactionState(): Promise<TransactionState | undefined>
  /** Introspection, one method per request kind; called through `introspect` of core/engine/catalog.ts. */
  readonly catalog: Catalog
  /** Sessions of the server other than this one (drivers with `sessionActions`). */
  sessions?(): Promise<ServerSession[]>
  /** Cancels the running statement of a server session, or terminates it. */
  stopSession?(id: string, action: SessionAction): Promise<void>
  close(): Promise<void>
}

export interface Driver {
  connect(config: ConnectionConfig): Promise<Session>
}
