// Settings of the settings dialog, loaded once from the server (settings.json in the data directory) and shared
import { defaultSettings, type Settings, type SettingsPatch } from '~~/core/data/settings.ts'

/** Sections of the settings dialog; the command palette opens the dialog at one of them. */
export const settingsSections = [
  { id: 'general', icon: 'i-lucide-sliders-horizontal' },
  { id: 'display', icon: 'i-lucide-table-2' },
  { id: 'csv', icon: 'i-lucide-file-spreadsheet' },
  { id: 'sqlFormat', icon: 'i-lucide-wand-sparkles' },
  { id: 'masking', icon: 'i-lucide-shield' },
  { id: 'mcp', icon: 'i-lucide-sparkles' },
] as const
export type SettingsSection = (typeof settingsSections)[number]['id']

const settings = ref<Settings>(defaultSettings)
let loaded: Promise<void> | undefined
// Saves run one after the other, so their answers cannot arrive out of order.
let saving: Promise<unknown> = Promise.resolve()

// A failed load is tried again by the next caller.
const load = () =>
  (loaded ??= api('/api/settings').then(
    (s) => void (settings.value = s),
    (e: unknown) => {
      loaded = undefined
      throw e
    },
  ))

export function useSettings() {
  load().catch(() => {})
  /** Posts only the changed keys; the server merges them, so changes of other windows stay. Fails until loaded. */
  const save = (patch: SettingsPatch) => {
    const run = saving.then(async () => {
      await load()
      settings.value = await api('/api/settings', { method: 'POST', body: patch })
    })
    saving = run.catch(() => {})
    return run
  }
  /** Reads the settings again, e.g. after an import. */
  const reload = () => {
    loaded = undefined
    return load()
  }
  /** Resolves once the settings are loaded. */
  const ready = () => load()
  return { settings: readonly(settings), save, reload, ready }
}
