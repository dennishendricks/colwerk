// Server only: Oracle's plans through DBMS_XPLAN and the statistics DBMS_STATS gathered
import type { DialectRuntime } from '../../core/engine/runtime.ts'
import type { QueryResult } from '../../core/types/index.ts'
import { oracleStats } from './stats.ts'

const lines = (r: QueryResult) => r.resultSets.flatMap((set) => set.rows.map((row) => String(row[0] ?? '')))

export const oracleRuntime: DialectRuntime = {
  /**
   * The plan goes into PLAN_TABLE and is formatted by DBMS_XPLAN; with `analyze`, the statement runs with row
   * statistics and DBMS_XPLAN reads the actual plan from the cursor cache, which needs SELECT on the V$ views.
   */
  async explain({ session: s, statement, analyze, run }) {
    if (analyze) {
      await run('alter session set statistics_level = all')
      try {
        await run(statement)
        const plan = lines(await run(`select * from table(dbms_xplan.display_cursor(null, null, 'ALLSTATS LAST'))`))
        return { plan: plan.join('\n') }
      } finally {
        await s.execute('alter session set statistics_level = typical', { rowLimit: 1 }).catch(() => {})
      }
    }
    const id = `colwerk_${crypto.randomUUID().slice(0, 8)}`
    await run(`explain plan set statement_id = '${id}' for ${statement}`)
    try {
      return { plan: lines(await run(`select * from table(dbms_xplan.display(null, '${id}', 'TYPICAL'))`)).join('\n') }
    } finally {
      await s.execute(`delete from plan_table where statement_id = '${id}'`, { rowLimit: 1 }).catch(() => {})
    }
  },
  columnStats: oracleStats,
}
