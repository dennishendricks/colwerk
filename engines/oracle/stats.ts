// Oracle's column statistics from ALL_TAB_COLUMNS, as DBMS_STATS (usually the nightly maintenance job) gathered them
import type { CatalogStats, StatsContext } from '../../core/analysis/column-stats.ts'

// LOW_VALUE and HIGH_VALUE are the internal bytes of the value: decoded for numbers and character types only.
const decoded = (raw: string) => `case
    when c.data_type = 'NUMBER' then to_char(utl_raw.cast_to_number(c.${raw}))
    when c.data_type in ('VARCHAR2', 'CHAR') then utl_raw.cast_to_varchar2(c.${raw})
    when c.data_type in ('NVARCHAR2', 'NCHAR') then to_char(utl_raw.cast_to_nvarchar2(c.${raw}))
  end`

export async function oracleStats({ schema, table, rows, literal, run }: StatsContext): Promise<CatalogStats> {
  const set = await run(`select c.column_name, c.num_nulls, c.num_distinct, c.last_analyzed,
    ${decoded('low_value')}, ${decoded('high_value')}
  from all_tab_columns c
  where c.owner = ${literal(schema)} and c.table_name = ${literal(table)} and c.num_distinct is not null`)
  const stats: CatalogStats = { columns: {} }
  for (const [name, nulls, distinct, analyzed, low, high] of set?.rows ?? []) {
    stats.columns[name as string] = {
      ...(rows ? { nullFraction: Number(nulls) / rows } : {}),
      distinct: Number(distinct),
      ...(low !== null ? { min: low } : {}),
      ...(high !== null ? { max: high } : {}),
    }
    if (typeof analyzed === 'string' && (!stats.analyzedAt || analyzed > stats.analyzedAt)) stats.analyzedAt = analyzed
  }
  return stats
}
