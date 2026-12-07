// Saves the open tabs of one window (see server/utils/workspace.ts).

// Far above any real use: a bound for the size of workspace.json.
const MAX_WINDOWS = 100
const MAX_TABS = 1000

export default defineEventHandler(async (event) => {
  const body = await readBody<{ window?: unknown; tabs?: unknown; activeTabId?: string }>(event)
  if (typeof body?.window !== 'string' || !Array.isArray(body.tabs))
    throw createError({ statusCode: 400, message: 'window and tabs are required' })
  if (body.tabs.length > MAX_TABS)
    throw createError({ statusCode: 400, message: `At most ${MAX_TABS} tabs per window` })
  const { windows } = await getWorkspace()
  if (!Object.hasOwn(windows, body.window) && Object.keys(windows).length >= MAX_WINDOWS)
    throw createError({ statusCode: 400, message: `At most ${MAX_WINDOWS} windows` })
  await saveWindowWorkspace(body.window, { tabs: body.tabs, activeTabId: body.activeTabId })
  return { ok: true }
})
