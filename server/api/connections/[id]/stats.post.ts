// Column statistics of a table from the catalog, or from a sample of limited size where it has none.
// With `request` set, `/api/stats/<request>/cancel` abandons the call while it waits on the metadata session.
import { databaseField, tableStatsOf } from '#core'
import { z } from 'zod'

const statsBody = z.object({
  schema: z.string({ error: 'schema and table must be strings' }),
  table: z.string({ error: 'schema and table must be strings' }),
  database: databaseField,
  request: z
    .custom<string>()
    .optional()
    .transform((r) => (typeof r === 'string' ? r : undefined)),
})

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const { schema, table, database, request } = await readBodyWith(event, statsBody)
  const controller = new AbortController()
  if (request !== undefined) pendingStats.set(request, controller)
  try {
    return await dbCall(() => tableStatsOf(workbench, { connectionId: id, database }, schema, table, controller.signal))
  } finally {
    if (request !== undefined && pendingStats.get(request) === controller) pendingStats.delete(request)
  }
})
