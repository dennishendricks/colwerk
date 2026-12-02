// UI strings (app/composables/i18n.ts) as `$i18n`, `$t` and `<i18n-t>`; applies the language chosen in the application
// menu, without one the detected system language stays.
import { I18nT, useI18n } from '~/composables/i18n'

export default defineNuxtPlugin({
  name: 'i18n',
  setup(nuxtApp) {
    const i18n = useI18n()
    const chosen = useChosenLocale().value
    if (chosen) i18n.setLocale(chosen)
    nuxtApp.vueApp.component('I18nT', I18nT)
    return { provide: { i18n, t: i18n.t } }
  },
})
