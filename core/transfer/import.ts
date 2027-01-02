// Data import: one session reads the source and another writes the target. Batches commit separately, so a
// stopped import keeps the batches written before; ClickHouse writes each batch as one atomic insert without a
// transaction. `atomic` runs the whole load in one transaction instead, rolled back on an error or a cancel; where
// DDL commits (MySQL, Oracle, SAP HANA) CREATE TABLE and TRUNCATE run before it and stay. A commit that fails may have
// been carried out all the same: the import then stops and reports those rows as unconfirmed.
import { stat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { extensionsFor, fileFormat, scanSql } from './file-formats.ts'
import {
  beginSql,
  commitSql,
  existingKeysSql,
  type ImportStrategy,
  rollbackSql,
  strategies,
  truncateSql,
  upsertSql,
} from './import-sql.ts'
import type { TransferProgress } from './progress.ts'
import { sqlDialects } from '../../engines/index.ts'
import { loadDriver } from '../engine/registry.ts'
import { insertSql, maxInsertRows, qualifiedName } from '../sql/literals.ts'
import { isReadOnlyStatement, type SplitDialect } from '../sql/split.ts'
import {
  AppError,
  type CellValue,
  type DbError,
  type ResultColumn,
  type RowSink,
  type Session,
} from '../types/index.ts'
import type { SessionKey } from '../session/session-key.ts'
import { streamResult } from '../session/stream.ts'
import { CONNECTION_LOST } from '../session/utils.ts'
import type { Workbench } from '../session/workbench.ts'

export type ImportSource =
  | { kind: 'file'; path: string }
  | { kind: 'table'; connectionId: string; database?: string; schema: string; table: string }
  | { kind: 'query'; connectionId: string; database?: string; sql: string }

export interface ImportPlan {
  source: ImportSource
  /** Dialect of the source connection (file: duckdb), resolved by the server. */
  sourceDialect: SplitDialect
  target: {
    connectionId: string
    database?: string
    schema: string
    table: string
    dialect: SplitDialect
    create?: string
  }
  /** Source column index → target column with its type (for the literals). */
  columns: { source: number; name: string; type: string }[]
  strategy: ImportStrategy
  keys: string[]
  batchSize: number
  onError: 'stop' | 'skip'
  /** One transaction around the whole load (only where the target has transactions); implies `onError: 'stop'`. */
  atomic?: boolean
}

export interface ImportCounts {
  read: number
  inserted: number
  updated: number
  failed: number
}

export interface ImportProgress extends ImportCounts {
  /** How far the source is read, unset where its size is not known. The total of a table is the catalog's estimate. */
  source?: TransferProgress
}

export interface ImportSummary extends ImportCounts {
  cancelled: boolean
  error?: string
  /** Set when the import stopped at a COMMIT of unknown outcome: this many rows may or may not have been saved. */
  unconfirmed?: number
  errors: string[]
  durationMs: number
}

/** A private in-memory DuckDB session reading the file; `fn` gets it with the SELECT of the file's rows. */
async function withFileSession<T>(path: string, fn: (session: Session, sql: string) => Promise<T>): Promise<T> {
  const format = isAbsolute(path) ? fileFormat(path) : undefined
  if (!format) throw new AppError('unsupportedFile', `Not a supported data file: ${path}`, { params: { name: path } })
  const session = await (
    await loadDriver('duckdb')
  ).connect({ id: `import-${crypto.randomUUID()}`, name: 'import', dialect: 'duckdb', file: ':memory:' })
  try {
    // Duplicates the loop of core/drivers/lakehouse.ts; both could share a helper later.
    for (const name of extensionsFor(path, format)) {
      try {
        for (const sql of [`install ${name}`, `load ${name}`]) await session.execute(sql, { rowLimit: 1 })
      } catch (e) {
        const detail = (e as Error).message
        throw new AppError('extensionFailed', `The DuckDB extension ${name} could not be loaded: ${detail}`, {
          code: 'EEXTENSION',
          params: { name, detail },
        })
      }
    }
    return await fn(session, `select * from ${scanSql(path, format)}`)
  } finally {
    await session.close()
  }
}

/** The SELECT of a connection source. */
function sourceSql(source: Exclude<ImportSource, { kind: 'file' }>, dialect: SplitDialect): string {
  if (source.kind === 'table') return `select * from ${qualifiedName(dialect, [source.schema, source.table])}`
  const sql = source.sql.trim()
  if (!isReadOnlyStatement(sql, dialect)) {
    throw new AppError('importReadOnly', 'Only a single read-only statement can be imported.')
  }
  return sql
}

/** Columns and the first 20 rows of the source; for a table the declared column types. */
export async function previewImport(
  workbench: Workbench,
  source: ImportSource,
  sourceDialect: SplitDialect,
): Promise<{ columns: ResultColumn[]; rows: CellValue[][] }> {
  let result
  if (source.kind === 'file') {
    result = (await withFileSession(source.path, (s, sql) => s.execute(sql, { rowLimit: 20 }))).resultSets[0]
  } else {
    const owner = crypto.randomUUID()
    try {
      const key = { connectionId: source.connectionId, database: source.database, owner, purpose: 'source' } as const
      result = (await workbench.execute(key, sourceSql(source, sourceDialect), 20, 60)).resultSets[0]
    } finally {
      await workbench.close(owner)
    }
  }
  if (!result) throw new AppError('noResultSet', 'The statement returned no result set.')
  const { columns, rows } = result
  if (source.kind === 'table') {
    const declared = await workbench.introspect(
      source.connectionId,
      { kind: 'columns', schema: source.schema, table: source.table },
      false,
      source.database,
    )
    for (const c of columns) c.type = declared.find((d) => d.name === c.name)?.type ?? c.type
  }
  return { columns, rows }
}

/**
 * Runs the import and answers with its summary. `progress` is updated while it runs. Errors after the first row
 * was read end up in the summary so that the counts reach the caller; earlier ones (DDL, truncate, opening the
 * source) are thrown.
 */
export async function runImport(
  workbench: Workbench,
  id: string,
  plan: ImportPlan,
  progress: ImportProgress,
  signal: AbortSignal,
): Promise<ImportSummary> {
  const { target, strategy, keys, columns } = plan
  const names = columns.map((c) => c.name)
  if (
    !columns.length ||
    new Set(names).size !== names.length ||
    (strategy === 'upsert' && (!keys.length || keys.some((k) => !names.includes(k)))) ||
    !strategies(target.dialect, !!target.create).includes(strategy) ||
    (plan.atomic && !beginSql(target.dialect))
  ) {
    throw new AppError('importInvalid', 'The import settings are incomplete or not supported by the target.')
  }
  const { dialect } = target
  const table = [target.schema, target.table]
  // Both sessions belong to the import: `cancel(id)` and `close(id)` reach them.
  const targetKey: SessionKey = {
    connectionId: target.connectionId,
    database: target.database,
    owner: id,
    purpose: 'target',
  }
  const exec = (sql: string, rowLimit = 1) => workbench.execute(targetKey, sql, rowLimit, 3600)
  const started = Date.now()
  const errors: string[] = []
  // Rows of the batch that failed and stopped the import.
  let failedRows = 0
  let unconfirmed: number | undefined

  const keyIndexes = keys.map((k) => names.indexOf(k))
  const keyColumns = keyIndexes.map((i) => columns[i]!)
  const begin = beginSql(dialect)
  // Each batch in its own transaction, unless the whole load is one.
  const batchBegin = plan.atomic ? undefined : begin
  const ddlInTransaction = plan.atomic && sqlDialects[dialect].transactionalDdl

  /** Writes `rows` (in target column order); returns how many of them replaced an existing row. */
  async function write(rows: CellValue[][]): Promise<number> {
    let existing = 0
    if (strategy === 'upsert') {
      const sql = existingKeysSql(
        dialect,
        table,
        keyColumns,
        rows.map((r) => keyIndexes.map((i) => r[i]!)),
      )
      if (sql) existing = Number((await exec(sql)).resultSets[0]?.rows[0]?.[0] ?? 0)
    }
    await exec(
      strategy === 'upsert' ? upsertSql(dialect, table, columns, keys, rows) : insertSql(dialect, table, columns, rows),
    )
    return existing
  }

  // Without a transaction around it a statement commits by itself: a lost connection leaves its outcome open.
  const lostCommit = (e: unknown) => CONNECTION_LOST.has((e as DbError).code ?? '')

  async function writeBatch(batch: CellValue[][]) {
    const rows = batch.map((r) => columns.map((c) => r[c.source] ?? null))
    let committing = false
    try {
      if (batchBegin) await exec(batchBegin)
      const existing = await write(rows)
      if (batchBegin) {
        committing = true
        await exec(commitSql(dialect))
      }
      progress.inserted += rows.length - existing
      progress.updated += existing
    } catch (e) {
      if (batchBegin) await exec(rollbackSql(dialect)).catch(() => {})
      // Never written again, as that could insert the rows twice.
      if (committing || (!begin && lostCommit(e))) {
        unconfirmed = rows.length
        throw e
      }
      signal.throwIfAborted()
      if (plan.onError === 'stop' || plan.atomic) {
        failedRows = rows.length
        throw e
      }
      for (const row of rows) {
        signal.throwIfAborted()
        try {
          const existing = await write([row])
          progress.inserted += 1 - existing
          progress.updated += existing
        } catch (rowError) {
          if (lostCommit(rowError)) {
            unconfirmed = 1
            throw rowError
          }
          progress.failed++
          if (errors.length < 10) errors.push((rowError as Error).message)
        }
      }
    }
  }

  const n = Math.min(plan.batchSize, maxInsertRows(dialect))
  const pending: CellValue[][] = []
  const sink: RowSink = {
    columns: () => {},
    rows: async (chunk) => {
      signal.throwIfAborted()
      progress.read += chunk.length
      if (progress.source?.unit === 'rows') progress.source.done = progress.read
      pending.push(...chunk)
      while (pending.length >= n) await writeBatch(pending.splice(0, n))
    },
  }

  const readAll = async (read: (sink: RowSink) => Promise<void>, cancel: () => Promise<void>) => {
    // The target too: its statements may run long (timeout 3600 s).
    const onAbort = () => {
      void cancel()
      void workbench.cancel(id).catch(() => {})
    }
    signal.addEventListener('abort', onAbort)
    try {
      await read(sink)
      if (pending.length) await writeBatch(pending.splice(0))
    } finally {
      signal.removeEventListener('abort', onAbort)
    }
  }

  /** The row count of a table source from the catalog statistics; undefined where it has none. */
  async function rowEstimate({ connectionId, database, schema, table }: Extract<ImportSource, { kind: 'table' }>) {
    const tables = await workbench.introspect(connectionId, { kind: 'tables', schema }, false, database).catch(() => [])
    return tables.find((t) => t.name === table)?.rowEstimate || undefined
  }

  const counts = (): ImportCounts => {
    const { read, inserted, updated, failed } = progress
    return { read, inserted, updated, failed }
  }

  let streaming = false
  try {
    if (ddlInTransaction) await exec(begin!)
    if (target.create) await exec(target.create)
    if (strategy === 'truncate') await exec(truncateSql(dialect, table))
    if (plan.atomic && !ddlInTransaction) await exec(begin!)
    streaming = true
    const { source } = plan
    if (source.kind === 'file') {
      const { size } = await stat(source.path)
      await withFileSession(source.path, async (session, sql) => {
        // DuckDB measures the progress of a query only with its progress bar on; it must not print the bar. It updates
        // the progress only when the reading call does work itself, not while threads fill the buffer ahead of a
        // slower target: hence one thread. The rows are converted and written one by one anyway.
        await session.execute(
          'set enable_progress_bar = true; set enable_progress_bar_print = false; set progress_bar_time = 0; set threads = 1',
          { rowLimit: 1 },
        )
        const bytes: TransferProgress = (progress.source = { done: 0, total: size, unit: 'bytes' })
        await readAll(
          (s) =>
            session.stream(sql, {
              columns: s.columns,
              rows: (rows) => {
                bytes.done = Math.round((session.progress?.() ?? 0) * size)
                return s.rows(rows)
              },
            }),
          () => session.cancel(),
        )
      })
    } else {
      const sql = sourceSql(source, plan.sourceDialect)
      if (source.kind === 'table') {
        const total = await rowEstimate(source)
        if (total) progress.source = { done: 0, total, unit: 'rows' }
      }
      await readAll(
        (s) =>
          streamResult(
            workbench,
            { connectionId: source.connectionId, database: source.database, owner: id, purpose: 'source' },
            sql,
            s,
          ),
        // Cancelled with the target: `cancel(id)` reaches all sessions of the import.
        async () => {},
      )
    }
    if (plan.atomic) {
      await exec(commitSql(dialect)).catch((e) => {
        unconfirmed = progress.inserted + progress.updated
        throw e
      })
    }
    return { ...counts(), cancelled: false, errors, durationMs: Date.now() - started }
  } catch (e) {
    if (plan.atomic) {
      await exec(rollbackSql(dialect)).catch(() => {})
      progress.inserted = progress.updated = 0
    }
    if (!streaming) throw e
    progress.failed += failedRows
    const cancelled = signal.aborted
    return {
      ...counts(),
      cancelled,
      ...(!cancelled && { error: (e as Error).message }),
      ...(unconfirmed !== undefined && { unconfirmed }),
      errors,
      durationMs: Date.now() - started,
    }
  } finally {
    await workbench.close(id)
  }
}
