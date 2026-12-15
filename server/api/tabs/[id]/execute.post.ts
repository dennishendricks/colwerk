import { limitResult, type QueryParams } from '#core'

const MAX_ROW_LIMIT = 100_000
const MAX_TIMEOUT = 86_400

export default defineEventHandler(async (event) => {
  const tabId = getRouterParam(event, 'id')!
  const { connectionId, database, sql, rowLimit, timeout, params } = await readBody<{
    connectionId: string
    database?: string
    sql: string
    rowLimit?: number
    timeout?: number
    params?: QueryParams
  }>(event)
  if (typeof connectionId !== 'string' || typeof sql !== 'string' || !sql.trim()) {
    throw createError({ statusCode: 400, message: 'connectionId and sql are required' })
  }
  const limit = Math.min(Math.max(Math.trunc(Number(rowLimit) || 200), 1), MAX_ROW_LIMIT)
  const seconds = Math.min(Math.max(Math.trunc(Number(timeout) || 60), 1), MAX_TIMEOUT)
  const db = parseDatabase(database)
  const executedAt = new Date().toISOString()
  // The statement would otherwise run to its end after a reload.
  onClientGone(event, () => workbench.cancel(tabId).catch(() => {}))
  try {
    // Bounded for the editor: long cells cut, rows past the budget of a run left out (core/session/result-limits.ts).
    const result = limitResult(
      workbench.cells,
      tabId,
      await dbCall(() => workbench.execute(tabId, connectionId, sql, limit, seconds, db, parseParams(params))),
    )
    const { durationMs, affectedRows, resultSets } = result
    recordHistory({
      connectionId,
      sql,
      executedAt,
      durationMs,
      rowCount: resultSets.at(-1)?.rows.length,
      affectedRows,
    })
    return result
  } catch (e) {
    recordHistory({
      connectionId,
      sql,
      executedAt,
      durationMs: Date.now() - Date.parse(executedAt),
      error: (e as Error).message,
    })
    throw e
  }
})
