import { readFile, stat } from 'node:fs/promises'
import { decodeText } from '#core'
import { z } from 'zod'

// Reads a query file (.sql, .sqlplan) at a path chosen in the native open dialog (`/api/dialog`).

// Larger files are refused: their text would go into the editor, the workspace file and the history.
const MAX_MB = 20
// Any absolute path on purpose: the user picks it in a native dialog. Only the app's own frontend can call this,
// through the per-launch session token (server/middleware/security.ts).
const readFileBody = z.object({ path: absolutePath() })

export default defineEventHandler(async (event) => {
  const { path } = await readBodyWith(event, readFileBody)
  // A missing file is reported by readFile below.
  const size = await stat(path).then(
    (s) => s.size,
    () => 0,
  )
  if (size > MAX_MB * 1024 * 1024) {
    throw createError({
      statusCode: 400,
      message: `The file is larger than ${MAX_MB} MB and cannot be opened.`,
      data: { key: 'fileTooLarge', params: { size: MAX_MB } },
    })
  }
  try {
    return { sql: decodeText(new Uint8Array(await readFile(path))) }
  } catch (e) {
    throw createError({ statusCode: 400, message: (e as Error).message })
  }
})
