// Settings of the settings dialog, loaded once from the server (settings.json in the data directory) and shared
import { defaultSettings, type Settings, type SettingsPatch } from '~~/core/data/settings.ts'

/** Sections of the settings dialog; the command palette opens the dialog at one of them. */
export const settingsSections = [
  { id: 'editor', icon: 'i-lucide-square-code' },
  { id: 'csv', icon: 'i-lucide-file-spreadsheet' },
  { id: 'sqlFormat', icon: 'i-lucide-wand-sparkles' },
  { id: 'masking', icon: 'i-lucide-shield' },
  { id: 'history', icon: 'i-lucide-history' },
  { id: 'mcp', icon: 'i-lucide-sparkles' },
] as const
export type SettingsSection = (typeof settingsSections)[number]['id']

const settings = ref<Settings>(defaultSettings)
let loaded: Promise<void> | undefined
// Saves run one after the other, so their answers cannot arrive out of order.
let saving: Promise<unknown> = Promise.resolve()

// A failed load is tried again by the next caller.
const load = () =>
  (loaded ??= api<Settings>('/api/settings').then(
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
      settings.value = await api<Settings>('/api/settings', { method: 'POST', body: patch })
    })
    saving = run.catch(() => {})
    return run
  }
  return { settings: readonly(settings), save }
}
