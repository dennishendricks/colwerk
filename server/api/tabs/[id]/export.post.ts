import {
  cancelExports,
  type CellValue,
  databaseField,
  type ExportFormat,
  exportResult,
  isReadOnlyStatement,
  paramsField,
  type ResultColumn,
  sqlDialect,
  streamResult,
  writeExport,
  type WriteExportOptions,
} from '#core'
import { z } from 'zod'

const ROW_BATCH = 1000

const exportBody = z.object({
  format: z.custom<ExportFormat>().optional(),
  // Any absolute path on purpose: the user picks it in a native dialog. Only the app's own frontend can call this,
  // through the per-launch session token (server/middleware/security.ts).
  path: absolutePath(),
  connectionId: z.string({ error: 'connectionId is required' }).optional(),
  database: databaseField,
  sql: z.string({ error: 'connectionId and sql, or columns and rows are required' }).optional(),
  params: paramsField,
  // Checked below: without both the statement runs again. Not parsed cell by cell, they may be large.
  columns: z.custom<ResultColumn[]>().optional(),
  rows: z.custom<CellValue[][]>().optional(),
  cut: z.array(z.object({ row: z.number(), column: z.number(), key: z.number() })).optional(),
  limit: z
    .custom<number>()
    .optional()
    .transform((l) => (Number.isInteger(l) && l! >= 0 ? l : undefined)),
  insert: z.custom<{ table: string[]; batchSize: number }>().optional(),
  /** `gzip` or `zstd`, for the text formats. */
  compression: z.unknown().optional(),
  /** Mask PII columns (core/mcp/masking.ts); the connection's column lists apply if `connectionId` is given. */
  mask: z.custom<boolean>().optional(),
})

// Two scopes: with `rows` the rows already shown in the grid are encoded as they are, their `cut` cells with the full
// values the server kept; otherwise the statement runs again in the tab's session and its full result is written, its
// first `limit` rows with one (the shown rows when they are too many to send).
// INSERT statements are written in the dialect of the connection the result came from.
// Answers once the file at `path` is complete.
export default defineEventHandler(async (event) => {
  const tabId = getRouterParam(event, 'id')!
  const body = await readBodyWith(event, exportBody)
  const format = parseFormat(body.format)
  const { path, connectionId, sql } = body
  const options: WriteExportOptions = { compression: parseCompression(body.compression, format) }
  if (format === 'insert') {
    if (typeof connectionId !== 'string') throw createError({ statusCode: 400, message: 'connectionId is required' })
    options.insert = parseInsertOptions(body.insert, sqlDialect((await store.get(connectionId)).dialect))
  }
  // CSV as chosen in the settings dialog.
  if (format === 'csv') options.csv = (await getSettings()).csv
  if (body.mask === true) {
    options.mask = await maskOptions(typeof connectionId === 'string' ? await store.get(connectionId) : undefined)
  }
  // The export would otherwise run to its end after a reload.
  onClientGone(event, () => {
    cancelExports(tabId)
    return workbench.cancel(tabId).catch(() => {})
  })
  if (Array.isArray(body.rows) && Array.isArray(body.columns)) {
    const { columns, rows } = body
    for (const { row, column, key } of body.cut ?? []) {
      const cells = rows[row]
      if (cells && column in cells) cells[column] = await dbCall(async () => workbench.cells.get(tabId, key))
    }
    const masked = await dbCall(() =>
      writeExport(
        tabId,
        format,
        path,
        async (sink) => {
          sink.columns(columns)
          // In batches, so the progress moves and a cancel takes effect.
          for (let i = 0; i < rows.length; i += ROW_BATCH) await sink.rows(rows.slice(i, i + ROW_BATCH))
        },
        { ...options, total: rows.length },
      ),
    )
    return { ok: true, masked }
  }
  if (typeof connectionId !== 'string' || typeof sql !== 'string' || !sql.trim()) {
    throw createError({ statusCode: 400, message: 'connectionId and sql, or columns and rows are required' })
  }
  // Running the statement again must not repeat side effects (DML with RETURNING/OUTPUT, scripts).
  if (!isReadOnlyStatement(sql, sqlDialect((await store.get(connectionId)).dialect))) {
    throw createError({
      statusCode: 400,
      message: 'The full result can only be exported for a single read-only statement',
    })
  }
  const { database, params, limit } = body
  const key = { connectionId, database, owner: tabId }
  const masked = await dbCall(() =>
    writeExport(tabId, format, path, (sink) => streamResult(workbench, key, sql, sink, params, limit), {
      ...options,
      total: limit,
      direct: limit === undefined ? (target) => exportResult(workbench, key, sql, target, params) : undefined,
    }),
  )
  return { ok: true, masked }
})
