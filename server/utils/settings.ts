// Settings of the settings dialog in `settings.json` in the data directory (see core/data/settings.ts)
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { defaultDataDir, parseSettings, serializer, type Settings, writeAtomic } from '#core'

const file = () => join(defaultDataDir(), 'settings.json')
const serialized = serializer()

export async function getSettings(): Promise<Settings> {
  try {
    return parseSettings(JSON.parse(await readFile(file(), 'utf8')))
  } catch (e) {
    // A missing or broken file means the defaults.
    if ((e as { code?: string }).code === 'ENOENT' || e instanceof SyntaxError) return parseSettings({})
    throw e
  }
}

/** Saves the known settings of `value`, invalid ones replaced by their default; returns what was saved. */
export async function saveSettings(value: unknown): Promise<Settings> {
  const settings = parseSettings(value)
  await serialized(() => writeAtomic(file(), JSON.stringify(settings, null, 2)))
  return settings
}
