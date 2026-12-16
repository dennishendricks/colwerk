// Server only: DuckDB's text plans, also those of the lakehouses (engines/lakehouse), and data compare (./compare.ts)
import { type DialectRuntime, explainLines } from '../../core/engine/runtime.ts'
import { duckdbCompare } from './compare.ts'

export const duckdbRuntime: DialectRuntime = {
  compare: duckdbCompare,
  explain: async (ctx) => ({ plan: await explainLines(ctx, ctx.analyze ? 'explain analyze' : 'explain') }),
}
