import { engines, type IntrospectRequest, isSchemaObjectRequest } from '#core'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const { request, refresh, database } = await readBody<{
    request: IntrospectRequest
    refresh?: boolean
    database?: string
  }>(event)
  if (
    !['databases', 'schemas', 'tables', 'columns', 'indexes', 'routines', 'foreignKeys', 'ddl'].includes(
      request?.kind,
    ) &&
    !(request && isSchemaObjectRequest(request))
  ) {
    throw createError({ statusCode: 400, message: 'Invalid request' })
  }
  for (const key of ['schema', 'table', 'name']) {
    const value = (request as unknown as Record<string, unknown>)[key]
    if (value !== undefined && typeof value !== 'string') {
      throw createError({ statusCode: 400, message: `${key} must be a string` })
    }
  }
  if (isSchemaObjectRequest(request)) {
    const { dialect } = await store.get(id)
    if (!engines[dialect].capabilities.schemaObjects.includes(request.kind)) {
      throw createError({ statusCode: 400, message: 'Not available for this database' })
    }
  }
  const db = parseDatabase(database)
  // A bare string would be sent as text/html.
  if (request.kind === 'ddl') return { ddl: await dbCall(() => workbench.introspect(id, request, false, db)) }
  return dbCall(() => workbench.introspect(id, request, refresh === true, db))
})
