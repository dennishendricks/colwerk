// Applies the color palettes of the settings: Nuxt UI writes the shades of each, main.css picks per color mode
export default defineNuxtPlugin(() => {
  const appConfig = useAppConfig()
  const { settings } = useSettings()
  watchEffect(() => {
    const c = settings.value.colors
    // Keys beyond primary and neutral only get their `--ui-color-<key>-<shade>` variables, no component variants.
    Object.assign(appConfig.ui.colors, {
      primary: c.primary,
      neutral: c.neutral,
      'sql-keyword': c.keyword,
      'sql-string': c.string,
      'sql-number': c.number,
      'sql-type': c.type,
    })
  })
})
