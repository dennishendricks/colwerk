// Server only: ClickHouse's plans with their indexes and the plan check's estimates
import { clickhouseScans } from '../../core/analysis/plan-check.ts'
import { type DialectRuntime, explainLines } from '../../core/engine/runtime.ts'

export const clickhouseRuntime: DialectRuntime = {
  explain: async (ctx) => ({ plan: await explainLines(ctx, 'explain indexes = 1') }),
  async planScans(ctx) {
    const set = (await ctx.run(`explain estimate ${ctx.statement}`)).resultSets[0]
    return set ? clickhouseScans(set) : []
  },
}
