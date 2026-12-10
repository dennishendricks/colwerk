// Settings of the settings dialog, loaded once from the server (settings.json in the data directory) and shared
import { defaultSettings, type Settings } from '~~/core/data/settings.ts'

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

export function useSettings() {
  loaded ??= api<Settings>('/api/settings')
    .then((s) => void (settings.value = s))
    .catch(() => (loaded = undefined))
  const save = async (next: Settings) => {
    settings.value = await api<Settings>('/api/settings', { method: 'POST', body: next })
  }
  return { settings: readonly(settings), save }
}
