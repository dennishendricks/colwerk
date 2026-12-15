import { rename, rm, writeFile } from 'node:fs/promises'
import { isAbsolute } from 'node:path'

// Writes a query file (.sql) to a path chosen in the native save dialog (`/api/dialog`). Written next to
// the target and renamed, so a failed write leaves an existing file untouched.
export default defineEventHandler(async (event) => {
  const { path, sql } = await readBody<{ path?: string; sql?: string }>(event)
  // Any absolute path on purpose: the user picks it in a native dialog. Only the app's own frontend can call this,
  // through the per-launch session token (server/middleware/security.ts).
  if (typeof path !== 'string' || !isAbsolute(path)) {
    throw createError({ statusCode: 400, message: 'path must be an absolute path' })
  }
  if (typeof sql !== 'string') throw createError({ statusCode: 400, message: 'sql is required' })
  // A name of its own, so two saves of the same file do not write or remove each other's temporary file.
  const part = `${path}.${crypto.randomUUID()}.part`
  try {
    await writeFile(part, sql)
    await rename(part, path)
  } catch (e) {
    await rm(part, { force: true })
    throw createError({ statusCode: 400, message: (e as Error).message })
  }
  return { ok: true }
})
