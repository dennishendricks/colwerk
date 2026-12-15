// Unified value model: conversion of driver values, hex and ISO timestamps, and the CSV, Markdown and JSON text of
// cells
import type { CellValue } from '../types/index.ts'

/** Rows per `RowSink.rows` call when streaming. */
export const STREAM_BATCH = 1000

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'))

export function toHex(bytes: Uint8Array): string {
  let out = '0x'
  for (const b of bytes) out += HEX[b]
  return out
}

/** `2024-01-02 03:04:05.123+01` → `2024-01-02T03:04:05.123+01:00` (keeps full fractional precision). */
export function sqlTimestampToIso(value: string): string {
  return value
    .replace(' ', 'T')
    .replace(/([+-]\d{2})$/, '$1:00')
    .replace(/([+-]\d{2})(\d{2})$/, '$1:$2')
}

/** Converts driver-native values into the unified value model (see `CellValue`). */
export function normalizeValue(value: unknown): CellValue {
  if (value === null || value === undefined) return null
  switch (typeof value) {
    case 'string':
    case 'boolean':
      return value
    case 'number':
      return Number.isFinite(value) ? value : String(value)
    case 'bigint':
      return value.toString()
  }
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString()
  if (value instanceof Uint8Array) return toHex(value)
  if (Array.isArray(value)) return value.map(normalizeValue)
  if (typeof value === 'object') {
    const out: Record<string, CellValue> = {}
    for (const [k, v] of Object.entries(value)) out[k] = normalizeValue(v)
    return out
  }
  return String(value)
}

// The grid asks for the text of a cell on every render, sort, filter and search: objects are stringified once.
const objectTexts = new WeakMap<object, string>()
export function cellText(v: CellValue): string {
  if (typeof v !== 'object' || v === null) return String(v)
  let text = objectTexts.get(v)
  if (text === undefined) objectTexts.set(v, (text = JSON.stringify(v)))
  return text
}

export const csvDelimiters = [';', ',', '\t', '|'] as const
export const csvQuotes = ['"', "'"] as const
/** `double` repeats the quote character (RFC 4180), `backslash` puts `\` before it and before every `\`. */
export const csvEscapes = ['double', 'backslash'] as const
/** `utf-8-bom` and `utf-16le` start with a byte order mark. */
export const csvEncodings = ['utf-8-bom', 'utf-8', 'utf-16le', 'windows-1252'] as const

export interface CsvOptions {
  delimiter: (typeof csvDelimiters)[number]
  quote: (typeof csvQuotes)[number]
  escape: (typeof csvEscapes)[number]
  encoding: (typeof csvEncodings)[number]
  /** Puts `'` before text starting with `=`, `+`, `-` or `@`, so spreadsheets do not run it as a formula. */
  escapeFormulas: boolean
}

export const defaultCsvOptions: CsvOptions = {
  delimiter: ';',
  quote: '"',
  escape: 'double',
  encoding: 'utf-8-bom',
  escapeFormulas: false,
}

// Numbers in text form (BIGINT, DECIMAL) stay as they are.
const FORMULA = /^[=+\-@]/
const NUMBER = /^[+-]?\d+(\.\d+)?([eE][+-]?\d+)?$/

/** CSV field: every value is quoted, NULL is an empty field. */
export function csvField(
  v: CellValue,
  { quote, escape, escapeFormulas }: Pick<CsvOptions, 'quote' | 'escape' | 'escapeFormulas'> = defaultCsvOptions,
) {
  if (v === null) return ''
  let text = cellText(v)
  if (escapeFormulas && typeof v === 'string' && FORMULA.test(text) && !NUMBER.test(text)) text = `'${text}`
  const escaped =
    escape === 'double'
      ? text.replaceAll(quote, quote + quote)
      : text.replaceAll('\\', '\\\\').replaceAll(quote, `\\${quote}`)
  return quote + escaped + quote
}

/** One CSV line without line break. */
export const csvLine = (fields: CellValue[], options: CsvOptions = defaultCsvOptions) =>
  fields.map((f) => csvField(f, options)).join(options.delimiter)

/** Markdown table cell: NULL is empty (like CSV), `|` and backslashes are escaped, line breaks become `<br>`. */
export function markdownField(v: CellValue): string {
  return v === null
    ? ''
    : cellText(v)
        .replace(/[\\|]/g, '\\$&')
        .replace(/\r?\n|\r/g, '<br>')
}

/** Header, separator and one line per row. */
export function markdownTable(names: string[], rows: CellValue[][]): string {
  const line = (fields: string[]) => `| ${fields.join(' | ')} |`
  return [
    line(names.map(markdownField)),
    line(names.map(() => '---')),
    ...rows.map((cells) => line(names.map((_, i) => markdownField(cells[i] ?? null)))),
  ].join('\n')
}

/** Header, separator and one row. */
export const markdownRow = (names: string[], cells: CellValue[]) => markdownTable(names, [cells])

/** Repeated names (e.g. `id` of a join) get a suffix, for formats that address columns by name. */
export function uniqueNames(names: string[]): string[] {
  const seen = new Set<string>()
  return names.map((name) => {
    let unique = name
    for (let i = 1; seen.has(unique); i++) unique = `${name}_${i}`
    seen.add(unique)
    return unique
  })
}

/** One JSON object per row, keyed by column name. */
export const jsonRecord = (names: string[], row: CellValue[]) =>
  JSON.stringify(Object.fromEntries(names.map((n, i) => [n, row[i] ?? null])))
