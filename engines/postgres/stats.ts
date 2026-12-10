// PostgreSQL's column statistics from pg_stats, as ANALYZE (or autovacuum) gathered them
import type { CatalogStats, StatsContext } from '../../core/analysis/column-stats.ts'

/** Elements of a PostgreSQL array literal (`{a,"b c",NULL}`) as text; a quoted `"NULL"` stays text. */
export function parsePgArray(text: string | null): (string | null)[] {
  const out: (string | null)[] = []
  if (!text || text.length < 3) return out
  let i = 1
  while (i < text.length - 1) {
    let value = ''
    if (text[i] === '"') {
      i++
      while (i < text.length && text[i] !== '"') {
        if (text[i] === '\\') i++
        value += text[i++]
      }
      i++
      out.push(value)
    } else {
      while (i < text.length - 1 && text[i] !== ',') value += text[i++]
      out.push(value === 'NULL' ? null : value)
    }
    i++
  }
  return out
}

export async function postgresStats({ schema, table, rows, literal: lit, run }: StatsContext): Promise<CatalogStats> {
  // Partitioned tables keep their statistics only with `inherited`; otherwise the table's own come first.
  const set = await run(`select distinct on (s.attname) s.attname, s.null_frac, s.n_distinct,
    s.most_common_vals::text, s.most_common_freqs::text, s.histogram_bounds::text,
    greatest(t.last_analyze, t.last_autoanalyze)
  from pg_stats s
  left join pg_stat_all_tables t on t.schemaname = s.schemaname and t.relname = s.tablename
  where s.schemaname = ${lit(schema)} and s.tablename = ${lit(table)}
  order by s.attname, s.inherited`)
  const stats: CatalogStats = { columns: {} }
  for (const [name, nullFrac, nDistinct, mcv, freqs, bounds, analyzed] of set?.rows ?? []) {
    const values = parsePgArray(mcv as string | null)
    const fractions = parsePgArray(freqs as string | null).map(Number)
    const histogram = parsePgArray(bounds as string | null)
    const n = Number(nDistinct)
    // Negative: the share of the rows, so it grows with the table.
    const distinct = n >= 0 ? n : rows === null ? undefined : Math.round(-n * rows)
    stats.columns[name as string] = {
      nullFraction: Number(nullFrac),
      distinct,
      // The ends of the histogram; values only among the most common ones lie outside it.
      ...(histogram.length ? { min: histogram[0], max: histogram.at(-1) } : {}),
      top: values.slice(0, 5).map((value, i) => ({ value, fraction: fractions[i] ?? 0 })),
    }
    if (analyzed) stats.analyzedAt = analyzed as string
  }
  return stats
}
