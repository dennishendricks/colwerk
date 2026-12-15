// Writes exports to the path chosen in the save dialog, through a temporary file; cancelling and option parsing
import { type FileHandle, open, rename, rm } from 'node:fs/promises'
import {
  AppError,
  createExporter,
  type CsvOptions,
  type Exporter,
  type ExportFormat,
  type ExportOptions,
  exportFormats,
  type MaskOptions,
  maskingSink,
  type RowSink,
} from '#core'

// The server writes exports directly to the path chosen in the native save dialog (`/api/dialog`):
// the desktop window does not save browser downloads. The file is written next to the target and
// renamed at the end, so a failed or cancelled export leaves an existing file untouched.
const running = new Map<AbortController, string>()

/**
 * Runs `produce` into the file at `path`; resolves once it is written completely, with the names of the columns
 * masked by `mask`.
 */
export async function writeExport(
  tabId: string,
  format: ExportFormat,
  path: string,
  produce: (sink: RowSink) => Promise<void>,
  options?: ExportOptions,
  csv?: CsvOptions,
  mask?: MaskOptions,
): Promise<string[]> {
  // Random, so two exports to the same path do not write into one temporary file.
  const part = `${path}.${crypto.randomUUID()}.part`
  const aborted = new AbortController()
  running.set(aborted, tabId)
  let file: FileHandle | undefined
  let exporter: Exporter | undefined
  let hasColumns = false
  let ok = false
  let masked: string[] = []
  try {
    const out = (file = await open(part, 'w'))
    const target = (exporter = createExporter(
      format,
      async (chunk) => {
        await out.write(chunk)
      },
      options,
      csv,
    ))
    const sink: RowSink = {
      columns: (columns) => {
        target.columns(columns)
        hasColumns = true
      },
      rows: (rows) => {
        aborted.signal.throwIfAborted()
        return target.rows(rows)
      },
    }
    await produce(mask ? maskingSink(sink, mask, (m) => (masked = m)) : sink)
    if (!hasColumns) throw new AppError('noResultSet', 'The statement returned no result set.')
    aborted.signal.throwIfAborted()
    await target.finish()
    ok = true
    return masked
  } finally {
    running.delete(aborted)
    // Each step runs even if the one before fails.
    try {
      await exporter?.dispose()
    } finally {
      try {
        await file?.close()
      } finally {
        await (ok ? rename(part, path) : rm(part, { force: true }))
      }
    }
  }
}

/** Number of running exports (for tests). */
export const runningExports = () => running.size

/** Aborts every running export of a tab; its statement is cancelled by the caller. */
export function cancelExports(tabId: string) {
  for (const [controller, tab] of running) {
    if (tab === tabId) controller.abort(new AppError('exportCancelled', 'Export was cancelled', { code: 'ECANCEL' }))
  }
}

export function parseFormat(value: unknown): ExportFormat {
  const format = exportFormats.find((f) => f === value)
  if (format) return format
  throw createError({ statusCode: 400, message: `format must be one of ${exportFormats.join(', ')}` })
}

/** Target table (1-3 parts) and rows per statement of an INSERT export. */
export function parseInsertOptions(body: unknown, dialect: ExportOptions['dialect']): ExportOptions {
  const { table, batchSize } = (body ?? {}) as { table?: unknown; batchSize?: unknown }
  if (
    !Array.isArray(table) ||
    table.length < 1 ||
    table.length > 3 ||
    !table.every((p) => typeof p === 'string' && p)
  ) {
    throw createError({
      statusCode: 400,
      message: 'The target table for INSERT statements is missing',
      data: { key: 'insertTableRequired' },
    })
  }
  const size = Number.isInteger(batchSize) ? (batchSize as number) : 100
  return { dialect, table, batchSize: Math.min(Math.max(size, 1), 10_000) }
}
