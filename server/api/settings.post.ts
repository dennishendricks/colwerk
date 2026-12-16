// Saves the changed settings of the settings dialog, merged into the stored ones; answers with the result
import type { Settings } from '#core'
import { z } from 'zod'

// Checked section by section when merged into the stored settings (mergeSettings, core/data/settings.ts).
const settingsBody = z.custom<{ [K in keyof Settings]?: Partial<Settings[K]> }>()

export default defineEventHandler(async (event) => saveSettings(await readBodyWith(event, settingsBody)))
