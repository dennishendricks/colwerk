// Execution plans in an open session: the plan shown to the user (`explainPlan`) and the scans of the plan check.
// The dialects' runtimes (engines/<name>/runtime.ts) run their EXPLAIN and read its output.
import type { SplitDialect } from '../../engines/index.ts'
import { dialectRuntimes } from '../../engines/drivers.ts'
import type { PlanFormat } from '../engine/runtime.ts'
import type { Scan } from './plan-check.ts'
import { CONNECTION_LOST, withTimeout } from '../session/utils.ts'
import type { QueryParams } from '../sql/params.ts'
import { DbError, type Session } from '../types/index.ts'

const PLAN_ROW_LIMIT = 10_000
const PLAN_CHECK_TIMEOUT = 10

/**
 * The plan of one statement as text (Showplan XML or JSON where `format` says so). `analyze` runs the statement. `dropSession` is
 * called when SQL Server cannot switch the plan option off again, so the session must not be used any further.
 * `params`: the statement's bound variables, bound in every statement the dialect runs for the plan.
 */
export async function explainPlan(
  s: Session,
  dialect: SplitDialect,
  statement: string,
  analyze: boolean,
  timeoutSeconds: number,
  dropSession: () => Promise<void>,
  params?: QueryParams,
): Promise<{ plan: string; durationMs: number; format?: PlanFormat }> {
  const started = performance.now()
  const run = (text: string, rowLimit = PLAN_ROW_LIMIT) =>
    withTimeout(s, timeoutSeconds, () => s.execute(text, { rowLimit, params }))
  const result = await dialectRuntimes[dialect].explain({ session: s, statement, analyze, run, dropSession, params })
  return { ...result, durationMs: performance.now() - started }
}

/**
 * Tables that the plans (EXPLAIN, never ANALYZE) of `statements` read completely. A statement whose EXPLAIN fails is
 * skipped; `dropSession` and `params` (bound variables of the statements) as in `explainPlan`.
 */
export async function planScans(
  s: Session,
  d: SplitDialect,
  statements: string[],
  dropSession: () => Promise<void>,
  params?: QueryParams,
): Promise<{ statement: string; scan: Scan }[]> {
  const scansOf = dialectRuntimes[d].planScans
  if (!scansOf) return []
  const scans: { statement: string; scan: Scan }[] = []
  const run = (text: string, rowLimit = PLAN_ROW_LIMIT) =>
    withTimeout(s, PLAN_CHECK_TIMEOUT, () => s.execute(text, { rowLimit, params }))
  for (const statement of statements) {
    try {
      for (const scan of await scansOf({ session: s, statement, run, dropSession, params })) {
        scans.push({ statement, scan })
      }
    } catch (e) {
      if (!(e instanceof DbError) || CONNECTION_LOST.has(e.code ?? '')) throw e
    }
  }
  return scans
}
