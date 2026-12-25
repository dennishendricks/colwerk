// Writes exports to the path chosen in the save dialog through a temporary `.part` file; cancels running exports
import { statSync } from 'node:fs'
import { type FileHandle, open, rename, rm } from 'node:fs/promises'
import { trackPartFile } from '../../data/part-files.ts'
import { type MaskOptions, maskingSink } from '../../mcp/masking.ts'
import { AppError, type FileTarget, type RowSink } from '../../types/index.ts'
import { type CsvOptions, defaultCsvOptions } from '../../values/model.ts'
import { type Compression, isCompressible } from '../file-formats.ts'
import type { ExportProgress } from '../progress.ts'
import type { Exporter, ExportOptions } from './common.ts'
import { compress } from './compression.ts'
import { createExporter, type ExportFormat } from './index.ts'

// The server writes exports directly to the path chosen in the native save dialog (`/api/dialog`):
// the desktop window does not save browser downloads. The file is written next to the target and
// renamed at the end, so a failed or cancelled export leaves an existing file untouched.
// `done` resolves once the export has cleaned up after itself (for the shutdown).
const running = new Map<AbortController, Running>()

interface Running {
  tabId: string
  done: Promise<void>
  started: number
  progress: Omit<ExportProgress, 'elapsedMs'>
  /** The file the database writes itself: its size is the progress. */
  direct?: string
}

export interface WriteExportOptions {
  /** Target and batch size of INSERT statements. */
  insert?: ExportOptions
  csv?: CsvOptions
  mask?: MaskOptions
  /** Text formats only. */
  compression?: Compression
  /** Number of rows `produce` writes, if known: the total of the progress. */
  total?: number
  /**
   * Lets the database write the file (`Session.exportFile`), tried first for CSV and Parquet without `mask`; if it
   * resolves to false, `produce` gives the rows.
   */
  direct?: (target: FileTarget) => Promise<boolean>
}

/**
 * Runs `produce` into the file at `path`; resolves once it is written completely, with the names of the columns
 * masked by `mask`.
 */
export async function writeExport(
  tabId: string,
  format: ExportFormat,
  path: string,
  produce: (sink: RowSink) => Promise<void>,
  { insert, csv, mask, compression, total, direct }: WriteExportOptions = {},
): Promise<string[]> {
  if (compression && !isCompressible(format)) throw new Error(`${format} files are not compressed`)
  // Random, so two exports to the same path do not write into one temporary file.
  const part = `${path}.${crypto.randomUUID()}.part`
  const aborted = new AbortController()
  const { promise: done, resolve } = Promise.withResolvers<void>()
  const progress: Running['progress'] = { done: 0, total, unit: 'rows', bytes: 0 }
  const run: Running = { tabId, done, started: Date.now(), progress }
  running.set(aborted, run)
  let file: FileHandle | undefined
  let exporter: Exporter | undefined
  let compressed: ReturnType<typeof compress> | undefined
  let release: (() => Promise<void>) | undefined
  let hasColumns = false
  let ok = false
  let masked: string[] = []
  try {
    release = await trackPartFile(part)
    if (direct && !mask && (format === 'csv' || format === 'parquet')) {
      run.direct = part
      const written = await direct(
        format === 'csv' ? { path: part, format, csv: csv ?? defaultCsvOptions, compression } : { path: part, format },
      )
      aborted.signal.throwIfAborted()
      if (written) {
        ok = true
        return masked
      }
      run.direct = undefined
    }
    const out = (file = await open(part, 'w'))
    const write = async (chunk: Uint8Array) => {
      await out.write(chunk)
      progress.bytes += chunk.length
    }
    if (compression) compressed = compress(write, compression)
    const target = (exporter = createExporter(format, compressed?.write ?? write, insert, csv))
    const sink: RowSink = {
      columns: (columns) => {
        target.columns(columns)
        hasColumns = true
      },
      rows: async (rows) => {
        aborted.signal.throwIfAborted()
        const more = await target.rows(rows)
        progress.done += rows.length
        return more
      },
    }
    await produce(mask ? maskingSink(sink, mask, (m) => (masked = m)) : sink)
    if (!hasColumns) throw new AppError('noResultSet', 'The statement returned no result set.')
    aborted.signal.throwIfAborted()
    await target.finish()
    await compressed?.end()
    ok = true
    return masked
  } finally {
    compressed?.destroy()
    // Each step runs even if the one before fails.
    try {
      await exporter?.dispose()
    } finally {
      try {
        await file?.close()
      } finally {
        try {
          await (ok ? rename(part, path) : rm(part, { force: true }))
          // Kept if that failed: the next start removes the file.
          await release?.()
        } finally {
          running.delete(aborted)
          resolve()
        }
      }
    }
  }
}

/** Progress of the export running for a tab, undefined if there is none. */
export function exportProgress(tabId: string): ExportProgress | undefined {
  const run = [...running.values()].find((r) => r.tabId === tabId)
  if (!run) return undefined
  const elapsedMs = Date.now() - run.started
  if (!run.direct) return { ...run.progress, elapsedMs }
  const bytes = statSync(run.direct, { throwIfNoEntry: false })?.size ?? 0
  return { done: bytes, unit: 'bytes', bytes, elapsedMs }
}

/** Number of running exports (for tests). */
export const runningExports = () => running.size

const cancelled = () => new AppError('exportCancelled', 'Export was cancelled', { code: 'ECANCEL' })

/** Aborts every running export of a tab; its statement is cancelled by the caller. */
export function cancelExports(tabId: string) {
  for (const [controller, run] of running) {
    if (run.tabId === tabId) controller.abort(cancelled())
  }
}

/** Aborts every running export; resolves once their files are cleaned up. Statements are cancelled by the caller. */
export async function abortExports() {
  for (const controller of running.keys()) controller.abort(cancelled())
  await Promise.all([...running.values()].map((run) => run.done))
}
