// Results of statements in the unified value model, and the options of executing them
import type { QueryParams } from '../sql/params.ts'

/**
 * Unified value model returned by every driver:
 * - BIGINT and DECIMAL/NUMERIC as string (no precision loss)
 * - timestamps/dates as ISO-8601 string
 * - binary data as hex string with `0x` prefix
 * - geometries (DuckDB, PostGIS, MySQL, SQL Server, SpatiaLite) as WKT, prefixed with `SRID=…;` when the value carries an SRID
 * - everything else as JSON-compatible value (number, string, boolean, null, arrays, objects)
 */
export type CellValue = string | number | boolean | null | CellValue[] | { [key: string]: CellValue }

export interface ResultColumn {
  name: string
  /** Database type name as reported by the driver (informational). */
  type: string
}

export interface ResultSet {
  columns: ResultColumn[]
  rows: CellValue[][]
  /** True when more rows existed than `rowLimit`, or than the editor's budget of a run left room for. */
  truncated: boolean
  /** Cells the editor got cut to their first characters (core/session/result-limits.ts); unset when none. */
  cut?: CutCell[]
  /**
   * Offset range in the SQL passed to `Session.execute` of the statement that produced this result set; unset when
   * the driver cannot tell (multi-statement batches on MySQL and SQL Server).
   */
  statement?: { from: number; to: number }
}

/**
 * A cell whose value the editor got cut to its first CELL_CHARS characters, as a string. The full value is kept on the
 * server for a while under `key` (GET /api/tabs/:id/cell).
 */
export interface CutCell {
  /** Index in the result set's rows. */
  row: number
  column: number
  /** Characters of the full value (strings; other values as JSON). */
  length: number
  key: number
}

export interface QueryResult {
  /** Every result set with rows, in order; `rowLimit` applies to each. */
  resultSets: ResultSet[]
  /** Rows affected by DML, when the driver reports it and no result set was returned. */
  affectedRows?: number
  durationMs: number
  /** Transaction state of the session after the statement; undefined if the driver cannot tell. */
  transaction?: TransactionState
  /** The tab's session was lost while idle and reopened before the statement: temp tables and settings are gone. */
  reconnected?: boolean
}

/** `failed`: a statement failed inside the transaction, only `ROLLBACK` is accepted (Postgres, DuckDB, SQL Server `XACT_STATE() = -1`). */
export type TransactionState = 'idle' | 'open' | 'failed'

export interface ExecuteOptions {
  rowLimit: number
  /** Bound variables: each statement's `${name}` uses go to the database as parameters (core/sql/params.ts). */
  params?: QueryParams
}
