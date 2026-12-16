// Server only: DuckDB's text plans, also those of the lakehouses (engines/lakehouse)
import { type DialectRuntime, explainLines } from '../../core/engine/runtime.ts'

export const duckdbRuntime: DialectRuntime = {
  explain: async (ctx) => ({ plan: await explainLines(ctx, ctx.analyze ? 'explain analyze' : 'explain') }),
}
