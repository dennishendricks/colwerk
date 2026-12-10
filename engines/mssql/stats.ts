// SQL Server's column statistics: the histogram of the statistics object a column leads (indexes, auto-created ones)
import type { CatalogStats, StatsContext } from '../../core/analysis/column-stats.ts'
import type { CellValue } from '../../core/types/index.ts'

interface Step {
  key: CellValue
  equal: number
  distinctRange: number
}

/** Statistics of one column from the steps of its histogram; `rows` of the table when they were gathered. */
export function histogramStats(steps: Step[], rows: number) {
  const nulls = steps.find((s) => s.key === null)?.equal ?? 0
  const values = steps.filter((s) => s.key !== null)
  return {
    nullFraction: rows ? nulls / rows : 0,
    // Each step's upper bound and the distinct values below it.
    distinct: values.reduce((n, s) => n + 1 + s.distinctRange, 0),
    min: values[0]?.key ?? null,
    max: values.at(-1)?.key ?? null,
    top: [...values]
      .sort((a, b) => b.equal - a.equal)
      .slice(0, 5)
      .map((s) => ({ value: s.key, fraction: rows ? s.equal / rows : 0 })),
  }
}

// sys.dm_db_stats_histogram needs SQL Server 2016 SP1 CU2; older servers fail, and the sample stands in.
export async function mssqlStats({ schema, table, literal, run }: StatsContext): Promise<CatalogStats> {
  const name = literal(`[${schema.replaceAll(']', ']]')}].[${table.replaceAll(']', ']]')}]`)
  const set = await run(`select c.name, s.stats_id, p.rows, p.last_updated,
    convert(nvarchar(4000), h.range_hi_key, 126), h.equal_rows, h.distinct_range_rows
  from sys.stats s
  join sys.stats_columns sc on sc.object_id = s.object_id and sc.stats_id = s.stats_id and sc.stats_column_id = 1
  join sys.columns c on c.object_id = sc.object_id and c.column_id = sc.column_id
  cross apply sys.dm_db_stats_properties(s.object_id, s.stats_id) p
  cross apply sys.dm_db_stats_histogram(s.object_id, s.stats_id) h
  where s.object_id = object_id(${name})
  order by c.name, p.last_updated desc, s.stats_id, h.step_number`)
  // A column may lead several statistics objects: the one updated last counts.
  const byColumn = new Map<string, { id: CellValue; rows: number; updated: CellValue; steps: Step[] }>()
  for (const [column, id = null, rows, updated = null, key = null, equal, distinctRange] of set?.rows ?? []) {
    const entry = byColumn.get(column as string) ?? { id, rows: Number(rows), updated, steps: [] }
    byColumn.set(column as string, entry)
    if (entry.id === id) entry.steps.push({ key, equal: Number(equal), distinctRange: Number(distinctRange) })
  }
  const stats: CatalogStats = { columns: {} }
  for (const [column, { rows, updated, steps }] of byColumn) {
    stats.columns[column] = histogramStats(steps, rows)
    if (typeof updated === 'string' && (!stats.analyzedAt || updated > stats.analyzedAt)) stats.analyzedAt = updated
  }
  return stats
}
