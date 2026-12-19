import { settingsParts, writeAtomic, writeSettingsFile } from '#core'
import { z } from 'zod'

const exportBody = z.object({
  path: absolutePath(),
  parts: z.array(z.enum(settingsParts)),
  passphrase: z.string().optional(),
})

// Writes the chosen parts as a settings file to `path`, chosen in the save dialog: the server reads the secrets
// itself, so they never pass through the UI; with a passphrase they are sealed with it, without one left out.
export default defineEventHandler(async (event) => {
  const { path, parts, passphrase } = await readBodyWith(event, exportBody)
  const has = (part: (typeof settingsParts)[number]) => parts.includes(part)
  const chosen = await store.list()
  const connections = !has('connections')
    ? undefined
    : passphrase
      ? await Promise.all(chosen.map((c) => store.get(c.id)))
      : chosen.map(({ hasPassword, hasSshSecret, hasMcpPassword, ...c }) => c)
  const file = await writeSettingsFile(
    {
      connections,
      settings: has('settings') ? await getSettings() : undefined,
      history: has('history') ? await getHistory() : undefined,
      snippets: has('snippets') ? await getSnippets() : undefined,
    },
    passphrase || undefined,
  )
  await writeAtomic(path, `${JSON.stringify(file, null, 2)}\n`)
  return { connections: connections?.length ?? 0, secrets: !!file.secrets }
})
