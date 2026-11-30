import { exportConnections } from '#core'

// The connections `ids` (default: all) as a Colwerk connection file, without passwords and other secrets.
export default defineEventHandler(async (event) => {
  const { ids } = (await readBody<{ ids?: string[] }>(event)) ?? {}
  const all = await store.list()
  return exportConnections(Array.isArray(ids) ? all.filter((c) => ids.includes(c.id)) : all)
})
