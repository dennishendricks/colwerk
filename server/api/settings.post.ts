// Saves the changed settings of the settings dialog, merged into the stored ones; answers with the result
export default defineEventHandler(async (event) => saveSettings(await readBody(event)))
