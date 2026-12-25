// Dates and times as the cell editor's pickers change them: the text of the value split into its parts and put together
// again, so what a picker does not change (fractional seconds, offset, separator) stays as it was
import type { EditorKind } from '../../core/session/table-edit.ts'

export type TemporalKind = Extract<EditorKind, 'date' | 'time' | 'timestamp' | 'timestamptz'>

interface Parts {
  date?: string
  separator: string
  /** `hh:mm:ss` */
  time?: string
  /** What the pickers do not show: `.123456`. */
  fraction: string
  /** `Z`, `+02:00` or none, with a blank before it if there was one. */
  zone: string
}

const TEXT = /^(\d{4}-\d{2}-\d{2})?([T ]?)(?:(\d{2}:\d{2}(?::\d{2})?)(\.\d+)?(\s?(?:Z|[+-]\d{2}(?::?\d{2})?))?)?$/

/** The parts of an ISO 8601 text; undefined for any other text (`infinity`, years past 9999, MySQL's `-12:30:00`). */
export function temporalParts(text: string): Parts | undefined {
  const m = text.trim().match(TEXT)
  if (!m) return undefined
  const [, date, separator, time, fraction = '', zone = ''] = m
  if (!!separator !== !!(date && time)) return undefined
  return { date, separator: separator || 'T', time: time?.padEnd(8, ':00'), fraction, zone }
}

/**
 * `text` with the date or time a picker chose. A value that was empty or not readable starts over: at midnight, and in
 * UTC (as the grid shows it) for a type with a time zone.
 */
export function withPart(text: string, kind: TemporalKind, part: { date: string } | { time: string }): string {
  const old = temporalParts(text)
  const { date, time } = { date: old?.date, time: old?.time, ...part }
  if (kind === 'date') return date ?? ''
  const zone = old?.time ? old.zone : kind === 'timestamptz' ? 'Z' : ''
  const clock = `${time ?? '00:00:00'}${old?.fraction ?? ''}${zone}`
  return kind !== 'time' && date ? `${date}${old?.separator ?? 'T'}${clock}` : clock
}
