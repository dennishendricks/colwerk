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
  const connection = await store.get(id)
  await store.save({ ...connection, variables: { ...connection.variables, ...variables } })
  return (await store.list()).find((c) => c.id === id)!
})
