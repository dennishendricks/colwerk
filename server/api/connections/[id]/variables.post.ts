// Stores values of query variables for a connection, merged into those it has, without closing its sessions (unlike
// saving the connection); answers with the connection
import { paramTypes } from '#core'
import { z } from 'zod'

const variablesBody = z.object({
  variables: z.record(z.string(), z.object({ value: z.string(), type: z.enum(paramTypes).optional() })),
})

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const { variables } = await readBodyWith(event, variablesBody)
  await store.update(id, (c) => ({ variables: { ...c.variables, ...variables } }))
  return (await store.list()).find((c) => c.id === id)!
})
