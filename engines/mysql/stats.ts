// Column statistics of MySQL (histograms of ANALYZE TABLE … UPDATE HISTOGRAM) and MariaDB (mysql.column_stats of
// ANALYZE TABLE … PERSISTENT FOR ALL); most tables have neither, and the sample stands in
import type { CatalogColumnStats, CatalogStats, StatsContext } from '../../core/analysis/column-stats.ts'
import { type CellValue, DbError } from '../../core/types/index.ts'

// Strings come as `base64:type254:<base64>`.
const value = (v: unknown): CellValue => {
  const base64 = typeof v === 'string' && v.match(/^base64:type\d+:(.*)$/)
  return base64 ? new TextDecoder().decode(Uint8Array.from(atob(base64[1]!), (c) => c.charCodeAt(0))) : (v as CellValue)
}

/** Statistics of one column from its MySQL histogram (JSON of information_schema.COLUMN_STATISTICS). */
export function mysqlHistogramStats(histogram: {
  buckets: unknown[][]
  'null-values'?: number
  'histogram-type'?: string
}): CatalogColumnStats {
  const { buckets } = histogram
  const singleton = histogram['histogram-type'] === 'singleton'
  // Singleton buckets: [value, cumulative frequency]; equi-height: [lower, upper, cumulative frequency, distinct].
  const share = (i: number) =>
    Number(buckets[i]![singleton ? 1 : 2]) - (i ? Number(buckets[i - 1]![singleton ? 1 : 2]) : 0)
  return {
    nullFraction: histogram['null-values'] ?? 0,
    distinct: singleton ? buckets.length : buckets.reduce((n, b) => n + Number(b[3]), 0),
    ...(buckets.length ? { min: value(buckets[0]![0]), max: value(buckets.at(-1)![singleton ? 0 : 1]) } : {}),
    ...(singleton
      ? {
          top: buckets
            .map((b, i) => ({ value: value(b[0]), fraction: share(i) }))
            .sort((a, b) => b.fraction - a.fraction)
            .slice(0, 5),
        }
      : {}),
  }
}

export async function mysqlStats({ schema, table, rows, literal, run }: StatsContext): Promise<CatalogStats> {
  const where = (db: string) => `${db} = ${literal(schema)} and table_name = ${literal(table)}`
  const stats: CatalogStats = { columns: {} }
  let set
  try {
    set = await run(
      `select column_name, histogram from information_schema.column_statistics where ${where('schema_name')}`,
    )
  } catch (e) {
    // MariaDB has no COLUMN_STATISTICS; its own statistics table may be readable.
    if (!(e instanceof DbError)) throw e
  }
  if (set) {
    for (const [name, json] of set.rows) {
      const histogram = typeof json === 'string' ? JSON.parse(json) : json
      stats.columns[name as string] = mysqlHistogramStats(histogram)
      const updated = histogram['last-updated'] as string | undefined
      // `2024-01-02 03:04:05.000000`, in UTC.
      const at = updated && `${updated.slice(0, 19).replace(' ', 'T')}Z`
      if (at && (!stats.analyzedAt || at > stats.analyzedAt)) stats.analyzedAt = at
    }
    return stats
  }
  const maria = await run(
    `select column_name, min_value, max_value, nulls_ratio, avg_frequency from mysql.column_stats where ${where('db_name')}`,
  )
  for (const [name, min, max, nulls, frequency] of maria?.rows ?? []) {
    const nullFraction = nulls === null ? undefined : Number(nulls)
    stats.columns[name as string] = {
      nullFraction,
      // Rows per distinct value, among the rows that are not NULL.
      ...(rows !== null && Number(frequency) > 0
        ? { distinct: Math.round((rows * (1 - (nullFraction ?? 0))) / Number(frequency)) }
        : {}),
      ...(min !== null ? { min } : {}),
      ...(max !== null ? { max } : {}),
    }
  }
  return stats
}
