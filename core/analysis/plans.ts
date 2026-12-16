// Execution plans of a tab's statements: the plan shown to the user (`explain`, `explainPlan` in an open session) and
// the full-scan warnings of the plan check (`planWarnings`, `planScans`). The dialects' runtimes
// (engines/<name>/runtime.ts) run their EXPLAIN and read its output.
import { planCheckDialects, type SplitDialect, sqlDialects } from '../../engines/index.ts'
import { dialectRuntimes } from '../../engines/drivers.ts'
import type { PlanFormat } from '../engine/runtime.ts'
import { DEFAULT_SCAN_ROWS, type PlanWarning, type Scan } from './plan-check.ts'
import { connectionFor, type SessionKey } from '../session/session-key.ts'
import { CONNECTION_LOST, withTimeout } from '../session/utils.ts'
import type { Workbench } from '../session/workbench.ts'
import { dmlKind } from '../sql/dml.ts'
import type { QueryParams } from '../sql/params.ts'
import { isReadOnlyStatement, isSelectStatement, splitStatements } from '../sql/split.ts'
import { AppError, DbError, type Session } from '../types/index.ts'

const PLAN_ROW_LIMIT = 10_000
const PLAN_CHECK_TIMEOUT = 10
const PLAN_CHECK_STATEMENTS = 10

/**
 * The execution plan of exactly one statement as text (Showplan XML or JSON where `format` says so), in
 * the tab's session (same session state as `execute`). `analyze` runs the statement, so it is only accepted for
 * read-only statements and not on SQLite, ClickHouse or HANA.
 */
export async function explain(
  wb: Workbench,
  key: SessionKey,
  sql: string,
  analyze: boolean,
  timeoutSeconds: number,
  params?: QueryParams,
): Promise<{ plan: string; durationMs: number; format?: PlanFormat }> {
  const { dialect } = await connectionFor(wb, key)
  // Checked here, not only in the UI: Postgres and DuckDB would run a second statement as such.
  const ranges = splitStatements(sql, dialect)
  if (ranges.length !== 1) throw new AppError('explainSingle', 'Only a single statement can be explained.')
  const statement = sql.slice(ranges[0]!.from, ranges[0]!.to)
  if (analyze && (!sqlDialects[dialect].analyze || !isReadOnlyStatement(statement, dialect))) {
    throw new AppError(
      'analyzeReadOnly',
      'ANALYZE executes the statement and is only available for read-only statements.',
    )
  }
  return wb.runTab(key, (s) =>
    explainPlan(
      s,
      dialect,
      statement,
      analyze,
      timeoutSeconds,
      () => wb.close(key.owner, key.purpose ?? 'main'),
      params,
    ),
  )
}

/**
 * Tables that the plans (EXPLAIN, never ANALYZE) of the first statements of `sql` read completely, with at least the
 * connection's `scanRowThreshold` rows. Runs in the tab's session (same temp tables and search path as `execute`);
 * a statement whose EXPLAIN fails is skipped.
 */
export async function planWarnings(
  wb: Workbench,
  key: SessionKey,
  sql: string,
  params?: QueryParams,
): Promise<PlanWarning[]> {
  const { config, dialect: d } = await connectionFor(wb, key)
  if (!planCheckDialects.includes(d)) return []
  const candidates = splitStatements(sql, d)
    .slice(0, PLAN_CHECK_STATEMENTS)
    .map((r) => sql.slice(r.from, r.to))
    .filter((text) => isSelectStatement(text, d) || (sqlDialects[d].planCheck!.dml && dmlKind(text, d)))
  const scans = await wb.runTab(key, (s) =>
    planScans(s, d, candidates, () => wb.close(key.owner, key.purpose ?? 'main'), params),
  )
  const threshold = config.scanRowThreshold ?? DEFAULT_SCAN_ROWS
  const warnings = new Map<string, PlanWarning>()
  for (const { statement, scan } of scans) {
    let rows = scan.rows
    if (rows === undefined && scan.schema) {
      const tables = await wb
        .introspect(key.connectionId, { kind: 'tables', schema: scan.schema }, false, key.database, key.scope)
        .catch(() => [])
      const table =
        tables.find((t) => t.name === scan.table) ??
        tables.find((t) => t.name.toLowerCase() === scan.table.toLowerCase())
      rows = table?.rowEstimate ?? undefined
    }
    if (rows === undefined || rows < threshold) continue
    const table = scan.schema ? `${scan.schema}.${scan.table}` : scan.table
    if (rows > (warnings.get(table)?.rows ?? 0)) warnings.set(table, { statement, table, rows })
  }
  return [...warnings.values()]
}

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
