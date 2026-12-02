// The UI languages and the chosen one, kept in a cookie
/** The languages of the UI strings (i18n/locales). */
export type Locale = 'de' | 'en'

/**
 * The language chosen in the application menu (app/plugins/i18n.ts applies it on start). A cookie,
 * since localStorage is tied to the port, which the desktop app picks anew on every start.
 */
export const useChosenLocale = () => useCookie<Locale | undefined>('colwerk-locale', { maxAge: 10 * 365 * 24 * 3600 })
