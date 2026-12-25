// Display text of grid cells by the display settings: dates, times and time zones, numbers; the values stay raw
import type { CellValue } from '../../core/types/index.ts'
import type { DisplayOptions } from '../../core/data/settings.ts'
import { parseTimestamp } from '../../core/transfer/export/timestamp.ts'
import { cellText } from '../../core/values/model.ts'

// The type names of the result's columns tell temporal and numeric columns apart; the value's shape decides the rest.
const TEMPORAL_TYPE = /date|time/i
const NUMERIC_TYPE = /int|dec|num|money|float|double|real/i
const INTEGER_TYPE = /int/i
const NUMERIC = /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i
const TIME = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(?:Z|[+-]\d{2}(?::?\d{2})?)?$/
const FRACTION = /\.(\d+)/

type Parts = { y: number; mo: number; d: number; h: number; mi: number; s: number; frac: string }
type Kind = 'date' | 'time' | 'timestamp'

// Intl formatters are costly to build, so one per locale and options.
const formatters = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>()
function cached<T extends Intl.NumberFormat | Intl.DateTimeFormat>(key: unknown[], make: () => T): T {
  const id = JSON.stringify(key)
  let f = formatters.get(id)
  if (!f) formatters.set(id, (f = make()))
  return f as T
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0')

/** `yyyy yy MM M dd d HH H hh h mm ss S… a`, text in single quotes taken literally. */
export function formatPattern(pattern: string, p: Parts): string {
  return pattern.replace(/'([^']*)'|yyyy|yy|MM|M|dd|d|HH|H|hh|h|mm|ss|S+|a/g, (token, literal?: string) => {
    if (literal !== undefined) return literal
    const h12 = p.h % 12 || 12
    switch (token) {
      case 'yyyy':
        return pad(p.y, 4)
      case 'yy':
        return pad(p.y % 100)
      case 'MM':
        return pad(p.mo)
      case 'M':
        return String(p.mo)
      case 'dd':
        return pad(p.d)
      case 'd':
        return String(p.d)
      case 'HH':
        return pad(p.h)
      case 'H':
        return String(p.h)
      case 'hh':
        return pad(h12)
      case 'h':
        return String(h12)
      case 'mm':
        return pad(p.mi)
      case 'ss':
        return pad(p.s)
      case 'a':
        return p.h < 12 ? 'AM' : 'PM'
      default:
        return p.frac.padEnd(token.length, '0').slice(0, token.length)
    }
  })
}

// Wall-clock parts of a date or timestamp; one with a zone moves to UTC or to the local time zone.
function temporalParts(text: string, o: DisplayOptions): { kind: Kind; parts: Parts; zone: boolean } | undefined {
  const frac = text.match(FRACTION)?.[1] ?? ''
  const time = text.match(TIME)
  if (time) {
    const [h, mi, s] = [time[1], time[2], time[3]].map((x) => Number(x ?? 0)) as [number, number, number]
    return { kind: 'time', parts: { y: 1970, mo: 1, d: 1, h, mi, s, frac }, zone: false }
  }
  const ts = parseTimestamp(text)
  if (!ts) return undefined
  const date = new Date(Number(ts.micros / 1000n) - (Number(ts.micros % 1000n) < 0 ? 1 : 0))
  const local = ts.zone && o.timeZone === 'local'
  const parts = local
    ? {
        y: date.getFullYear(),
        mo: date.getMonth() + 1,
        d: date.getDate(),
        h: date.getHours(),
        mi: date.getMinutes(),
        s: date.getSeconds(),
        frac,
      }
    : {
        y: date.getUTCFullYear(),
        mo: date.getUTCMonth() + 1,
        d: date.getUTCDate(),
        h: date.getUTCHours(),
        mi: date.getUTCMinutes(),
        s: date.getUTCSeconds(),
        frac,
      }
  return { kind: ts.time ? 'timestamp' : 'date', parts, zone: ts.zone }
}

// `+01:00` of the local time zone at the given wall-clock time.
function localOffset(p: Parts) {
  const minutes = -new Date(p.y, p.mo - 1, p.d, p.h, p.mi, p.s).getTimezoneOffset()
  const sign = minutes < 0 ? '-' : '+'
  return `${sign}${pad(Math.floor(Math.abs(minutes) / 60))}:${pad(Math.abs(minutes) % 60)}`
}

function formatTemporal(text: string, o: DisplayOptions, locale: string | undefined): string {
  const t = temporalParts(text, o)
  if (!t) return text
  const { kind, parts: p, zone } = t
  if (o.dateFormat === 'custom') {
    return formatPattern(kind === 'date' ? o.datePattern : kind === 'time' ? o.timePattern : o.timestampPattern, p)
  }
  if (o.dateFormat === 'iso') {
    // Only timestamps with a zone change: they show in the chosen time zone.
    if (kind !== 'timestamp' || !zone) return text
    const fraction = p.frac ? `.${p.frac}` : ''
    const base = `${pad(p.y, 4)}-${pad(p.mo)}-${pad(p.d)}T${pad(p.h)}:${pad(p.mi)}:${pad(p.s)}${fraction}`
    return base + (o.timeZone === 'utc' ? 'Z' : localOffset(p))
  }
  // The parts are wall-clock time already, so they are formatted as UTC to keep Intl from shifting them.
  const wall = new Date(Date.UTC(2000, 0, 1, p.h, p.mi, p.s, Number(p.frac.padEnd(3, '0').slice(0, 3))))
  wall.setUTCFullYear(p.y, p.mo - 1, p.d)
  const digits = Math.min(p.frac.length, 3) as 0 | 1 | 2 | 3
  const options: Intl.DateTimeFormatOptions = { timeZone: 'UTC' }
  if (kind !== 'time') Object.assign(options, { year: 'numeric', month: '2-digit', day: '2-digit' })
  if (kind !== 'date') Object.assign(options, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  if (digits) options.fractionalSecondDigits = digits
  return cached(['date', locale, options], () => new Intl.DateTimeFormat(locale, options)).format(wall)
}

function formatNumber(value: number | string, type: string, o: DisplayOptions, locale: string | undefined) {
  const integer = INTEGER_TYPE.test(type) || (typeof value === 'number' && !type && Number.isInteger(value))
  const decimals = integer ? null : o.decimals
  if (o.numberFormat === 'plain' && decimals === null) return String(value)
  // Decimal strings keep their scale (`12.50`); formatting a string keeps all its digits.
  const scale = typeof value === 'string' ? Math.min(value.match(FRACTION)?.[1]?.length ?? 0, 100) : 0
  const options: Intl.NumberFormatOptions =
    decimals === null
      ? { minimumFractionDigits: scale, maximumFractionDigits: 100 }
      : { minimumFractionDigits: decimals, maximumFractionDigits: decimals }
  if (o.numberFormat === 'plain') options.useGrouping = false
  const loc = o.numberFormat === 'plain' ? 'en-US' : locale
  return cached(['number', loc, options], () => new Intl.NumberFormat(loc, options)).format(value as number)
}

/** The text a grid cell shows for NULL. */
export const nullDisplayText = (o: DisplayOptions) =>
  o.nullDisplay === 'empty' ? '' : o.nullDisplay === 'custom' ? o.nullText : 'NULL'

/**
 * The text a grid cell shows for a value that is not NULL, by its column's type name and the display settings.
 * `locale`: the system locale when undefined.
 */
export function displayText(value: CellValue, type: string, o: DisplayOptions, locale?: string): string {
  if (value === null) return ''
  if (typeof value === 'string' && TEMPORAL_TYPE.test(type)) return formatTemporal(value, o, locale)
  if (typeof value === 'number' || (typeof value === 'string' && NUMERIC_TYPE.test(type) && NUMERIC.test(value)))
    return formatNumber(value, type, o, locale)
  return cellText(value)
}
