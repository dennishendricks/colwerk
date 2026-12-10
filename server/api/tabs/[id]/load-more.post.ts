// The next rows of a truncated result, read on from the previous page or by running it again (Workbench.loadMore)
import type { QueryParams } from '#core'

const MAX_ROW_LIMIT = 100_000
const MAX_TIMEOUT = 86_400

export default defineEventHandler(async (event) => {
  const tabId = getRouterParam(event, 'id')!
  const { connectionId, database, sql, offset, rowLimit, timeout, params } = await readBody<{
    connectionId: string
    database?: string
    sql: string
    offset: number
    rowLimit?: number
    timeout?: number
    params?: QueryParams
  }>(event)
  if (typeof connectionId !== 'string' || typeof sql !== 'string' || !sql.trim()) {
    throw createError({ statusCode: 400, message: 'connectionId and sql are required' })
  }
  if (!Number.isInteger(offset) || offset < 0) {
    throw createError({ statusCode: 400, message: 'offset must be a non-negative integer' })
  }
  const limit = Math.min(Math.max(Math.trunc(Number(rowLimit) || 200), 1), MAX_ROW_LIMIT)
  const seconds = Math.min(Math.max(Math.trunc(Number(timeout) || 60), 1), MAX_TIMEOUT)
  const db = parseDatabase(database)
  return dbCall(() => workbench.loadMore(tabId, connectionId, sql, offset, limit, seconds, db, parseParams(params)))
})
