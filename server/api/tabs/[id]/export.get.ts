import { exportProgress } from '#core'

// Progress of the tab's running export (POST of the same path).
export default defineEventHandler((event) => {
  const progress = exportProgress(getRouterParam(event, 'id')!)
  if (!progress) throw createError({ statusCode: 404, message: 'No running export' })
  return progress
})
