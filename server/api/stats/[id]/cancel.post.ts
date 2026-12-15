// Abandons a table statistics request of the column profile: skipped if it still waits on the metadata session
export default defineEventHandler((event) => {
  pendingStats.get(getRouterParam(event, 'id')!)?.abort()
  return { ok: true }
})
