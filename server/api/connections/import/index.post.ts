import { isAbsolute } from 'node:path'
import { previewConnectionImport, readImport } from '#core'

// Imports the selected connections (`keys`, see ImportCandidate.key) of a source's file; the file is read again,
// so that passwords and SSH secrets never pass through the UI. `passwords` holds those the user typed in.
// References to password managers are only kept if confirmed one by one in `refs` (`<key>:passwordRef`,
// `<key>:sshSecretRef`): a shared file could otherwise send any secret of the user's vault to its server.
export default defineEventHandler(async (event) => {
  const { source, path, keys, passwords, refs } = await readBody<{
    source?: string
    path?: string
    keys?: string[]
    passwords?: Record<string, string>
    refs?: string[]
  }>(event)
  const known = importSource(source)
  if (typeof path !== 'string' || !isAbsolute(path) || !Array.isArray(keys)) {
    throw createError({ statusCode: 400, message: 'path (absolute) and keys are required' })
  }
  const result = await dbCall(() => readImport(known, path))
  const { items } = previewConnectionImport(result, await store.list(), path)
  const imported: string[] = []
  const failed: { name: string; message: string }[] = []
  for (const [i, c] of result.candidates.entries()) {
    if (!keys.includes(c.key) || items[i]!.duplicate) continue
    const confirmed = (field: 'passwordRef' | 'sshSecretRef') =>
      Array.isArray(refs) && refs.includes(`${c.key}:${field}`) ? c.config[field] : undefined
    try {
      await store.save(
        parseConnection({
          ...c.config,
          passwordRef: confirmed('passwordRef'),
          sshSecretRef: confirmed('sshSecretRef'),
          id: undefined,
          password: passwords?.[c.key] || c.config.password || '',
          sshSecret: c.config.sshSecret,
        }),
      )
      imported.push(c.key)
    } catch (e) {
      failed.push({ name: c.config.name, message: e instanceof Error ? e.message : String(e) })
    }
  }
  return { imported: imported.length, failed }
})
