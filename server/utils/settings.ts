// Settings of the settings dialog in `settings.json` in the data directory (see core/data/settings.ts)
import { join } from 'node:path'
import {
  defaultDataDir,
  mergeSettings,
  parseSettings,
  readJsonFile,
  serializer,
  type Settings,
  writeAtomic,
} from '#core'

const file = () => join(defaultDataDir(), 'settings.json')
const serialized = serializer()

const isObject = (value: unknown): value is object =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

// A missing or damaged file means the defaults; a damaged one is moved aside, so the next save does not overwrite it.
const load = async () => parseSettings(await readJsonFile(file(), isObject))

export const getSettings = () => serialized(load)

/** Merges the changed keys of `patch` into the stored settings (invalid ones get their default); returns the result. */
export function saveSettings(patch: unknown): Promise<Settings> {
  return serialized(async () => {
    const settings = mergeSettings(await load(), patch)
    await writeAtomic(file(), JSON.stringify(settings, null, 2))
    return settings
  })
}
