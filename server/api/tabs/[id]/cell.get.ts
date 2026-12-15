// The full value of a cell the editor got cut (core/session/result-limits.ts), by the `key` of its CutCell
export default defineEventHandler(async (event) => {
  const tabId = getRouterParam(event, 'id')!
  const key = Number(getQuery(event).key)
  if (!Number.isInteger(key)) throw createError({ statusCode: 400, message: 'key must be an integer' })
  return dbCall(async () => ({ value: workbench.cells.get(tabId, key) }))
})
