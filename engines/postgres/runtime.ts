// Server only: PostgreSQL's JSON plans, the plan check's sequential scans and the statistics of pg_stats
import { postgresScans } from '../../core/analysis/plan-check.ts'
import type { DialectRuntime } from '../../core/engine/runtime.ts'
import { postgresStats } from './stats.ts'

export const postgresRuntime: DialectRuntime = {
  explain: async (ctx) => {
    const prefix = ctx.analyze ? 'explain (analyze, buffers, format json)' : 'explain (format json)'
    // One row with the plan as a json value, which the driver hands over parsed.
    const plan = (await ctx.run(`${prefix} ${ctx.statement}`)).resultSets[0]?.rows[0]?.[0]
    return { plan: typeof plan === 'string' ? plan : JSON.stringify(plan, null, 2), format: 'postgres' }
  },
  async planScans(ctx) {
    const set = (await ctx.run(`explain (format json, verbose) ${ctx.statement}`)).resultSets[0]
    return set ? postgresScans(set.rows[0]![0]!) : []
  },
  columnStats: postgresStats,
}
