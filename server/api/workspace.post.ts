// Saves the open tabs of one window (see server/utils/workspace.ts).
import { z } from 'zod'

// Far above any real use: a bound for the size of workspace.json.
const MAX_WINDOWS = 100
const MAX_TABS = 1000

const required = 'window and tabs are required'
const workspaceBody = z.object({
  window: z.string({ error: required }),
  // Saved as they are, restored by the app (composables/tabs.ts).
  tabs: z.array(z.unknown(), { error: required }).max(MAX_TABS, `At most ${MAX_TABS} tabs per window`),
  activeTabId: z.string().optional(),
  // The split view, saved as it is like the tabs.
  split: z.unknown().optional(),
})

export default defineEventHandler(async (event) => {
  const body = await readBodyWith(event, workspaceBody)
  const { windows } = await getWorkspace()
  if (!Object.hasOwn(windows, body.window) && Object.keys(windows).length >= MAX_WINDOWS)
    throw createError({ statusCode: 400, message: `At most ${MAX_WINDOWS} windows` })
  await saveWindowWorkspace(body.window, { tabs: body.tabs, activeTabId: body.activeTabId, split: body.split })
  return { ok: true }
})
