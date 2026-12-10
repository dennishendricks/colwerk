// SAP HANA's column statistics: the distinct count of a column store table's dictionary (M_CS_COLUMNS)
import type { CatalogStats, StatsContext } from '../../core/analysis/column-stats.ts'

export async function hanaStats({ schema, table, literal, run }: StatsContext): Promise<CatalogStats> {
  // One row per partition; the largest dictionary is a lower bound of the table's distinct values.
  const set = await run(`select column_name, max(distinct_count) from m_cs_columns
  where schema_name = ${literal(schema)} and table_name = ${literal(table)}
  group by column_name`)
  const stats: CatalogStats = { columns: {} }
  for (const [name, distinct] of set?.rows ?? []) {
    // 0 for columns not loaded into memory: unknown rather than empty.
    if (Number(distinct) > 0) stats.columns[name as string] = { distinct: Number(distinct) }
  }
  return stats
}
