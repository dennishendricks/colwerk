import { previewConnectionImport, readImport } from '#core'
import { z } from 'zod'

const required = 'path (absolute) and keys are required'
const importBody = z.object({
  source: importSourceField,
  path: absolutePath(required),
  keys: z.array(z.string(), { error: required }),
  passwords: z.record(z.string(), z.string()).optional(),
  refs: z.array(z.string()).optional(),
})

// Imports the selected connections (`keys`, see ImportCandidate.key) of a source's file; the file is read again,
// so that passwords and SSH secrets never pass through the UI. `passwords` holds those the user typed in.
// References to password managers are only kept if confirmed one by one in `refs` (`<key>:passwordRef`,
// `<key>:sshSecretRef`): a shared file could otherwise send any secret of the user's vault to its server.
export default defineEventHandler(async (event) => {
  const { source, path, keys, passwords, refs } = await readBodyWith(event, importBody)
  const result = await dbCall(() => readImport(source, path))
  const { items } = previewConnectionImport(result, await store.list(), path)
  const imported: string[] = []
  const failed: { name: string; message: string }[] = []
  for (const [i, c] of result.candidates.entries()) {
    if (!keys.includes(c.key) || items[i]!.duplicate) continue
    const confirmed = (field: 'passwordRef' | 'sshSecretRef') =>
      refs?.includes(`${c.key}:${field}`) ? c.config[field] : undefined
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
