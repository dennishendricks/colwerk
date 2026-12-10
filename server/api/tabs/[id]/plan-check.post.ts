import type { QueryParams } from '#core'

export default defineEventHandler(async (event) => {
  const tabId = getRouterParam(event, 'id')!
  const { connectionId, database, sql, params } = await readBody<{
    connectionId: string
    database?: string
    sql: string
    params?: QueryParams
  }>(event)
  if (typeof connectionId !== 'string' || typeof sql !== 'string' || !sql.trim()) {
    throw createError({ statusCode: 400, message: 'connectionId and sql are required' })
  }
  const db = parseDatabase(database)
  return { warnings: await dbCall(() => workbench.planWarnings(tabId, connectionId, sql, db, parseParams(params))) }
})
