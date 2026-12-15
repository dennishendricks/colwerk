// Column statistics of a table from the catalog, or from a sample of limited size where it has none.
// With `request` set, `/api/stats/<request>/cancel` abandons the call while it waits on the metadata session.
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const { schema, table, database, request } = await readBody<{
    schema?: unknown
    table?: unknown
    database?: string
    request?: unknown
  }>(event)
  if (typeof schema !== 'string' || typeof table !== 'string') {
    throw createError({ statusCode: 400, message: 'schema and table must be strings' })
  }
  const controller = new AbortController()
  if (typeof request === 'string') pendingStats.set(request, controller)
  try {
    return await dbCall(() => workbench.tableStats(id, schema, table, parseDatabase(database), controller.signal))
  } finally {
    if (typeof request === 'string' && pendingStats.get(request) === controller) pendingStats.delete(request)
  }
})
