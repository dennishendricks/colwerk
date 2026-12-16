export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  runningCompares.get(id)?.abort()
  // Both sides of the compare (core/compare/data.ts).
  await dbCall(() => workbench.cancel(id))
  return { ok: true }
})
