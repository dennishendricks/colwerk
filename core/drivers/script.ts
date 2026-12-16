// The script loop of the drivers' execute(): statements one by one with bound values, error positions mapped back
// into the script, result sets cut to the row limit and affected rows added up
import { type BoundStatement, bindParams, type QueryParams } from '../sql/params.ts'
import { type SplitDialect, type SplitOptions, splitStatements, type StatementRange } from '../sql/split.ts'
import type { CellValue, DbError, QueryResult, ResultSet } from '../types/index.ts'

export interface StatementOptions {
  params?: QueryParams
  /** The driver's error for what a statement threw; its `position`, if any, counts in `bound.sql`. */
  wrap: (e: unknown, bound: BoundStatement) => DbError
  /** Prefix of the error of a statement in a script of several: `<label> N: `; none when unset. */
  label?: string
  split?: SplitOptions
}

/**
 * Runs the statements of `sql` one after another through `run`, each with its `params` bound. A failing statement
 * stops the script; its error's position is moved from the bound statement into `sql`.
 */
export async function forEachStatement(
  sql: string,
  dialect: SplitDialect,
  { params, wrap, label, split }: StatementOptions,
  run: (bound: BoundStatement, range: StatementRange, count: number) => Promise<void>,
): Promise<void> {
  const ranges = splitStatements(sql, dialect, split)
  for (const [i, range] of ranges.entries()) {
    const bound = bindParams(sql.slice(range.from, range.to), dialect, params)
    try {
      await run(bound, range, ranges.length)
    } catch (e) {
      const err = wrap(e, bound)
      if (err.position !== undefined) err.position = range.from + bound.offset(err.position)
      if (label && ranges.length > 1) err.message = `${label} ${i + 1}: ${err.message}`
      throw err
    }
  }
}

/** A result set of one statement; rows beyond the row limit are allowed, `runScript` cuts them. */
export type StatementResultSet = Omit<ResultSet, 'truncated'> & { truncated?: boolean }

export interface StatementResult {
  resultSets: StatementResultSet[]
  /** Rows the statement changed; unset when the driver does not report it. */
  affectedRows?: number
}

/**
 * `Session.execute` of a script: `runOne` runs one bound statement (`range` in `sql`; `count`: statements in the
 * script) and returns its result sets, with `statement` set where the driver can tell. Errors are prefixed with
 * `Statement N:` (`label`), affected rows count only when no statement returned a result set.
 */
export async function runScript(
  sql: string,
  dialect: SplitDialect,
  { rowLimit, label = 'Statement', ...options }: StatementOptions & { rowLimit: number },
  runOne: (bound: BoundStatement, range: StatementRange, count: number) => Promise<StatementResult>,
): Promise<QueryResult> {
  const started = performance.now()
  const resultSets: ResultSet[] = []
  let affectedRows: number | undefined
  await forEachStatement(sql, dialect, { ...options, label }, async (bound, range, count) => {
    const result = await runOne(bound, range, count)
    for (const { rows, truncated, ...set } of result.resultSets) {
      const limited: ResultSet = { ...set, rows: [], truncated: truncated ?? false }
      takeRows(limited, rows, rowLimit)
      resultSets.push(limited)
    }
    if (result.affectedRows !== undefined) affectedRows = (affectedRows ?? 0) + result.affectedRows
  })
  return {
    resultSets,
    affectedRows: resultSets.length ? undefined : affectedRows,
    durationMs: performance.now() - started,
  }
}

/**
 * Adds `rows` to `set` up to `rowLimit` rows; rows left over mark it truncated. Returns whether `set` takes more
 * rows, i.e. whether a driver reading in batches should go on.
 */
export function takeRows(set: { rows: CellValue[][]; truncated: boolean }, rows: CellValue[][], rowLimit: number) {
  const room = rowLimit - set.rows.length
  set.rows.push(...rows.slice(0, room))
  if (rows.length > room) set.truncated = true
  return !set.truncated
}
