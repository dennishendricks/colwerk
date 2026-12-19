import { previewSettingsFile, readSettingsFile } from '#core'
import { z } from 'zod'

const previewBody = z.object({ path: absolutePath() })

// What importing the settings file at `path` would bring: its parts, and per connection whether it is new, the same
// as a local one or a conflict with it. Nothing is saved, the secrets stay sealed.
export default defineEventHandler(async (event) => {
  const { path } = await readBodyWith(event, previewBody)
  return dbCall(async () =>
    previewSettingsFile(await readSettingsFile(path), path, await store.list(), await getSnippets()),
  )
})
