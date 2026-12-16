import { fileDialog } from '#core'
import { z } from 'zod'

const text = z
  .custom<string>()
  .optional()
  .transform((v) => (typeof v === 'string' ? v : ''))
const dialogBody = z.object({
  kind: z.enum(['open', 'save', 'folder'], { error: 'kind must be open, save or folder' }),
  defaultName: text,
  title: text,
})

// Opens a native file dialog on this machine (the server only listens on 127.0.0.1) and answers
// once it is closed; `path` is null if the user cancelled.
export default defineEventHandler(async (event) => {
  const { kind, defaultName, title } = await readBodyWith(event, dialogBody)
  return { path: (await dbCall(() => fileDialog(kind, defaultName, title))) ?? null }
})
