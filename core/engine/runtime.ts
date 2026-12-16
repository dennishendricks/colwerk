// Contract of a dialect's server-side runtime (engines/<name>/runtime.ts): execution plans, column statistics, plan
// check, dry run checks and compare in an open session; never part of the app. Also helpers the runtimes share.
import type { CatalogStats, StatsContext } from '../analysis/column-stats.ts'
import type { Scan } from '../analysis/plan-check.ts'
import type { CompareHook } from '../compare/hook.ts'
import type { QueryParams } from '../sql/params.ts'
import type { CellValue, QueryResult, Session } from '../types/index.ts'

/** A plan the app shows as a tree: Showplan XML (SQL Server), EXPLAIN as JSON (PostgreSQL, MySQL/MariaDB). */
export type PlanFormat = 'showplan' | 'postgres' | 'mysql'

export interface ExplainContext {
  session: Session
  statement: string
  /** Runs the statement too, to show the actual plan (only where the dialect's `analyze` is true). */
  analyze: boolean
  /** Runs SQL in the session with the plan's timeout and row limit (or `rowLimit`). */
  run: (sql: string, rowLimit?: number) => Promise<QueryResult>
  /** The session can no longer be used (an option could not be switched off again). */
  dropSession: () => Promise<void>
  /** Bound variables of the statement (core/sql/params.ts); `run` binds them. */
  params?: QueryParams
}

export interface DialectRuntime {
  // Execution plans (core/analysis/plans.ts)
  explain(ctx: ExplainContext): Promise<{ plan: string; format?: PlanFormat }>
  /** Plan check: tables the plan of a statement reads completely; present exactly where the dialect has `planCheck`. */
  planScans?(ctx: Omit<ExplainContext, 'analyze'>): Promise<Scan[]>
  // Column statistics (core/analysis/column-stats.ts)
  /** The optimizer's column statistics of a table, from the catalog only; undefined: the sample stands in. */
  columnStats?(ctx: StatsContext): Promise<CatalogStats>
  /** Before a dry run of `statement` (MySQL: refuses tables that cannot roll back). */
  checkDryRun?(session: Session, statement: string): Promise<void>
  /** Data and schema compare (core/compare); present where an engine of the dialect has supportsDataCompare. */
  compare?: CompareHook
}

/** Plan from a prefixed EXPLAIN whose last column holds the plan text, one row per line. */
export async function explainLines(
  ctx: ExplainContext,
  prefix: string,
  line: (row: CellValue[]) => string = (r) => String(r.at(-1)),
): Promise<string> {
  const result = await ctx.run(`${prefix} ${ctx.statement}`)
  return result.resultSets.map((set) => set.rows.map(line).join('\n')).join('\n\n')
}
