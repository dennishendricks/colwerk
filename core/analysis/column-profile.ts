// Profile of one column over the rows at hand (the rows loaded, a sample): distinct values, NULL share, min/max, most frequent values and a histogram
import type { CellValue } from '../types/index.ts'
import { cellText } from '../values/model.ts'

export interface ColumnProfile {
  rows: number
  nulls: number
  distinct: number
  min: CellValue
  max: CellValue
  /** Most frequent values, most frequent first. */
  top: { value: CellValue; count: number }[]
  /** Equal-width bins of numeric or temporal (ms since epoch) values; undefined for other columns. */
  histogram?: { from: number; to: number; count: number }[]
  temporal: boolean
}

// Decimals and big integers arrive as strings (unified value model), timestamps as ISO 8601.
const NUMERIC = /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i
const TEMPORAL = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/
const isNumeric = (v: CellValue) => typeof v === 'number' || (typeof v === 'string' && NUMERIC.test(v))
const key = (v: CellValue) => (typeof v === 'string' ? v : JSON.stringify(v))

export function profileColumn(values: CellValue[], bins = 20, topN = 5): ColumnProfile {
  const present = values.filter((v) => v !== null)
  const counts = new Map<string, { value: CellValue; count: number }>()
  for (const v of present) {
    const entry = counts.get(key(v))
    if (entry) entry.count++
    else counts.set(key(v), { value: v, count: 1 })
  }
  const numeric = present.length > 0 && present.every(isNumeric)
  const temporal = !numeric && present.length > 0 && present.every((v) => typeof v === 'string' && TEMPORAL.test(v))
  const order = numeric
    ? (a: CellValue, b: CellValue) => Number(a) - Number(b)
    : (a: CellValue, b: CellValue) => (cellText(a) < cellText(b) ? -1 : cellText(a) > cellText(b) ? 1 : 0)
  let min: CellValue = null
  let max: CellValue = null
  for (const v of present) {
    if (min === null || order(v, min) < 0) min = v
    if (max === null || order(v, max) > 0) max = v
  }
  const top = [...counts.values()].sort((a, b) => b.count - a.count).slice(0, topN)
  const histogram =
    numeric || temporal
      ? histogramOf(
          present.map((v) => (numeric ? Number(v) : Date.parse(v as string))),
          bins,
        )
      : undefined
  return {
    rows: values.length,
    nulls: values.length - present.length,
    distinct: counts.size,
    min,
    max,
    top,
    histogram,
    temporal,
  }
}

function histogramOf(numbers: number[], bins: number) {
  let lo = Infinity
  let hi = -Infinity
  for (const n of numbers) {
    if (n < lo) lo = n
    if (n > hi) hi = n
  }
  // A single value: one bin.
  const n = hi > lo ? bins : 1
  const width = (hi - lo) / n
  const result = Array.from({ length: n }, (_, i) => ({ from: lo + i * width, to: lo + (i + 1) * width, count: 0 }))
  for (const x of numbers) result[Math.min(n - 1, width ? Math.floor((x - lo) / width) : 0)]!.count++
  if (n > 0) result[n - 1]!.to = hi
  return result
}
