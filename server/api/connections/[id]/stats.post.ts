// Column statistics of a table from the catalog, or from a sample of limited size where it has none.
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const { schema, table, database } = await readBody<{ schema?: unknown; table?: unknown; database?: string }>(event)
  if (typeof schema !== 'string' || typeof table !== 'string') {
    throw createError({ statusCode: 400, message: 'schema and table must be strings' })
  }
  return dbCall(() => workbench.tableStats(id, schema, table, parseDatabase(database)))
})
