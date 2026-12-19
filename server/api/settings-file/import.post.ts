import { AppError, planSettingsImport, readSettingsFile, settingsParts } from '#core'
import { z } from 'zod'

const importBody = z.object({
  path: absolutePath(),
  parts: z.array(z.enum(settingsParts)),
  /** Ids (in the file) of the new connections to add and of the matching ones to replace. */
  add: z.array(z.string()).default([]),
  replace: z.array(z.string()).default([]),
  /** Without it the secrets of the file are left out. */
  passphrase: z.string().optional(),
})

// Imports the chosen parts of a settings file; the file is read again, so its secrets never pass through the UI.
// Settings replace the local ones, snippets and history are merged. A replaced connection's sessions are closed,
// which is refused while one of its tabs has a transaction open.
export default defineEventHandler(async (event) => {
  const { path, parts, add, replace, passphrase } = await readBodyWith(event, importBody)
  const has = (part: (typeof settingsParts)[number]) => parts.includes(part)
  return dbCall(async () => {
    const file = await readSettingsFile(path)
    const existing = await store.list()
    const plan = await planSettingsImport(
      file,
      existing,
      has('connections') ? { add, replace } : { add: [], replace: [] },
      passphrase || undefined,
    )
    const open = plan.save.find((s) => s.replaces && workbench.hasOpenTransaction(s.input.id))
    if (open) {
      const name = existing.find((c) => c.id === open.input.id)?.name ?? open.input.name
      throw new AppError('settingsImportTransaction', `${name} has a transaction open`, { params: { name } })
    }
    const failed = [...plan.failed]
    let connections = 0
    for (const { input, replaces } of plan.save) {
      try {
        await store.save(input)
        if (replaces) await closeSessions(input.id)
        connections++
      } catch (e) {
        failed.push({ name: input.name, message: e instanceof Error ? e.message : String(e) })
      }
    }
    if (has('settings') && file.settings) await saveSettings(file.settings)
    if (has('snippets') && file.snippets) await saveSnippets(file.snippets)
    if (has('history') && plan.history.length) await importHistory(plan.history)
    return { connections, failed }
  })
})
