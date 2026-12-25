// Parses the options of an export request: format and the target table of INSERT statements
import {
  type Compression,
  compressions,
  type ExportFormat,
  type ExportOptions,
  exportFormats,
  isCompressible,
} from '#core'

export function parseFormat(value: unknown): ExportFormat {
  const format = exportFormats.find((f) => f === value)
  if (format) return format
  throw createError({ statusCode: 400, message: `format must be one of ${exportFormats.join(', ')}` })
}

/** Compression of an export file, undefined for none. */
export function parseCompression(value: unknown, format: ExportFormat): Compression | undefined {
  if (value === undefined) return undefined
  if (typeof value === 'string' && Object.hasOwn(compressions, value) && isCompressible(format)) {
    return value as Compression
  }
  throw createError({ statusCode: 400, message: `Invalid compression of ${format}` })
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
