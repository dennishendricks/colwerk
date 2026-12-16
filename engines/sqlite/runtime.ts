// Server only: SQLite's query plan, indented by step, and data compare (./compare.ts)
import { type DialectRuntime, explainLines } from '../../core/engine/runtime.ts'
import { sqliteCompare } from './compare.ts'

export const sqliteRuntime: DialectRuntime = {
  compare: sqliteCompare,
  explain: async (ctx) => {
    // One row per step, indented below its parent step.
    const depth = new Map<unknown, number>()
    const plan = await explainLines(ctx, 'explain query plan', (r) => {
      depth.set(r[0], (depth.get(r[1]) ?? -1) + 1)
      return `${'  '.repeat(depth.get(r[0])!)}${r.at(-1)}`
    })
    return { plan }
  },
}
