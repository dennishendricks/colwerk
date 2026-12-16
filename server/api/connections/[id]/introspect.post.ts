import { databaseField, engines, type IntrospectRequest, isSchemaObjectRequest, schemaObjectKinds } from '#core'
import { z } from 'zod'

const kinds = ['databases', 'schemas', 'tables', 'columns', 'indexes', 'routines', 'foreignKeys', 'ddl']
const name = (key: string) => z.string({ error: `${key} must be a string` }).optional()

const introspectBody = z.object({
  request: z
    .looseObject(
      {
        kind: z.custom<IntrospectRequest['kind']>(
          (k) => [...kinds, ...schemaObjectKinds].includes(k as string),
          'Invalid request',
        ),
        schema: name('schema'),
        table: name('table'),
        name: name('name'),
      },
      { error: 'Invalid request' },
    )
    .transform((r) => r as IntrospectRequest),
  refresh: z.custom<boolean>().optional(),
  database: databaseField,
})

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const { request, refresh, database } = await readBodyWith(event, introspectBody)
  if (isSchemaObjectRequest(request)) {
    const { dialect } = await store.get(id)
    if (!engines[dialect].capabilities.schemaObjects.includes(request.kind)) {
      throw createError({ statusCode: 400, message: 'Not available for this database' })
    }
  }
  // A bare string would be sent as text/html.
  if (request.kind === 'ddl') return { ddl: await dbCall(() => workbench.introspect(id, request, false, database)) }
  return dbCall(() => workbench.introspect(id, request, refresh === true, database))
})
