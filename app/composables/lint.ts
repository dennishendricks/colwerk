// Switches for the editor's checks (names, writes without WHERE), kept in the settings (section Editor)
import type { EditorOptions } from '~~/core/data/settings.ts'

/** The checks as writable refs: the toolbar's menu and the settings dialog change the same setting. */
export function useLintSettings() {
  const { settings, save } = useSettings()
  const { t } = useI18n()
  const toast = useToast()
  const option = (key: 'lintNames' | 'lintWrites') =>
    computed({
      get: () => settings.value.editor[key],
      set: (value: boolean) =>
        save({ ...settings.value, editor: { ...settings.value.editor, [key]: value } as EditorOptions }).catch((e) =>
          toast.add({
            title: t('settings.saveFailed'),
            description: errorMessage(e),
            color: 'error',
            icon: 'i-lucide-circle-alert',
          }),
        ),
    })
  return { names: option('lintNames'), writes: option('lintWrites') }
}
