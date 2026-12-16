// Server only: SAP HANA's plans from EXPLAIN_PLAN_TABLE and the distinct counts of column store dictionaries
import type { DialectRuntime } from '../../core/engine/runtime.ts'
import { hanaStats } from './stats.ts'

export const hanaRuntime: DialectRuntime = {
  // The plan goes into EXPLAIN_PLAN_TABLE, indented by level here; the rows are deleted afterwards.
  async explain({ session: s, statement, run }) {
    const id = `colwerk_${crypto.randomUUID().slice(0, 8)}`
    await run(`explain plan set statement_name = '${id}' for ${statement}`)
    try {
      const result = await run(
        `select level, operator_name, operator_details, schema_name, table_name, output_size, subtree_cost
       from explain_plan_table where statement_name = '${id}' order by operator_id`,
      )
      const plan = (result.resultSets[0]?.rows ?? [])
        .map(([level, name, details, schema, tableName, rows, cost]) => {
          const target = tableName ? ` ${schema ? `${String(schema)}.` : ''}${String(tableName)}` : ''
          const info = details ? ` (${String(details).replace(/\s+/g, ' ')})` : ''
          return `${'  '.repeat(Math.max(0, Number(level) - 1))}${String(name)}${target}${info}  rows=${String(rows)} cost=${String(cost)}`
        })
        .join('\n')
      return { plan }
    } finally {
      await s.execute(`delete from explain_plan_table where statement_name = '${id}'`, { rowLimit: 1 }).catch(() => {})
    }
  },
  columnStats: hanaStats,
}
