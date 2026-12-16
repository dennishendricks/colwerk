// Switches for the editor's checks (names, writes without WHERE), kept in the settings (section Editor)

/** The checks as writable refs: the toolbar's menu and the settings dialog change the same setting. */
export function useLintSettings() {
  const { settings, save } = useSettings()
  const { t } = useI18n()
  const option = (key: 'lintNames' | 'lintWrites') =>
    computed({
      get: () => settings.value.editor[key],
      set: (value: boolean) => save({ editor: { [key]: value } }).catch((e) => toastError(t('settings.saveFailed'), e)),
    })
  return { names: option('lintNames'), writes: option('lintWrites') }
}
