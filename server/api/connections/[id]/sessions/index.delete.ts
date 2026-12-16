import { closeMonitor } from '#core'

// Closes the monitor's session when the monitor is closed.
export default defineEventHandler(async (event) => {
  await closeMonitor(workbench, getRouterParam(event, 'id')!)
  return { ok: true }
})
