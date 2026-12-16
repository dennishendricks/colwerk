import { exportConnections } from '#core'
import { z } from 'zod'

const exportBody = z.object({
  ids: z
    .custom<string[]>()
    .optional()
    .transform((ids) => (Array.isArray(ids) ? ids : undefined)),
})

// The connections `ids` (default: all) as a Colwerk connection file, without passwords and other secrets.
export default defineEventHandler(async (event) => {
  const { ids } = await readBodyWith(event, exportBody)
  const all = await store.list()
  return exportConnections(ids ? all.filter((c) => ids.includes(c.id)) : all)
})
