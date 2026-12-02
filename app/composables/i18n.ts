// UI strings of i18n/locales and engines/<name>/locales: lookup, `{name}` interpolation, `{'…'}` literals and plurals
import { defineComponent, h, type PropType } from 'vue'
import de from '~~/i18n/locales/de.json'
import en from '~~/i18n/locales/en.json'
import type { Locale } from '~/utils/locale'

interface Messages {
  [key: string]: string | Messages
}
type Params = Record<string, unknown>

const LOCALES: { code: Locale; language: string; name: string }[] = [
  { code: 'de', language: 'de-DE', name: 'Deutsch' },
  { code: 'en', language: 'en-US', name: 'English' },
]
const FALLBACK: Locale = 'en'

const engineFiles = import.meta.glob<Messages>('../../engines/*/locales/*.json', { eager: true, import: 'default' })

/** Deep copy of `source` into `target`; strings of `source` win. */
function merge(target: Messages, source: Messages): Messages {
  for (const [key, value] of Object.entries(source)) {
    const current = target[key]
    target[key] = typeof value === 'string' ? value : merge(typeof current === 'object' ? current : {}, value)
  }
  return target
}

const messages: Record<Locale, Messages> = { de: merge({}, de), en: merge({}, en) }
for (const [path, file] of Object.entries(engineFiles)) {
  const code = path.match(/\/(\w+)\.json$/)?.[1] as Locale
  if (messages[code]) merge(messages[code], file)
}

const isLocale = (code: unknown): code is Locale => LOCALES.some((l) => l.code === code)

/** The system language, as far as there are strings for it. */
const detected = (): Locale => navigator.languages.map((l) => l.slice(0, 2).toLowerCase()).find(isLocale) ?? FALLBACK

const locale = ref<Locale>(detected())

function lookup(code: Locale, key: string): string | undefined {
  let node: string | Messages | undefined = messages[code]
  for (const part of key.split('.')) node = typeof node === 'object' ? node[part] : undefined
  return typeof node === 'string' ? node : undefined
}

/** Forms separated by `|` outside of braces; two forms are singular | plural, three add a first one for zero. */
function pluralForm(message: string, count: number): string {
  const forms = message.split(/\|(?![^{]*\})/).map((f) => f.trim())
  if (forms.length < 2) return message
  const n = Math.abs(count)
  const index = forms.length === 2 ? (n === 1 ? 0 : 1) : Math.min(n, 2)
  return forms[index]!
}

/** Splits a message into texts and the names of its placeholders (odd indexes); `{'…'}` literals become text. */
function parts(message: string): string[] {
  const out = ['']
  let last = 0
  for (const m of message.matchAll(/\{\s*(?:'([^']*)'|(\w+))\s*\}/g)) {
    out[out.length - 1] += message.slice(last, m.index) + (m[1] ?? '')
    if (m[2] !== undefined) out.push(m[2], '')
    last = m.index + m[0].length
  }
  out[out.length - 1] += message.slice(last)
  return out
}

function message(key: string, count?: number): string {
  const text = lookup(locale.value, key) ?? lookup(FALLBACK, key) ?? key
  return count === undefined ? text : pluralForm(text, count)
}

/** The string of `key` in the current language; `count` picks the plural form and is available as `{n}`. */
function t(key: string, params?: Params | number, count?: number): string {
  if (typeof params === 'number') [params, count] = [undefined, params]
  const values: Params = count === undefined ? (params ?? {}) : { n: count, count, ...params }
  return parts(message(key, count))
    .map((part, i) => (i % 2 ? String(values[part] ?? '') : part))
    .join('')
}

/** Whether `key` has a string in the current language. */
const te = (key: string) => lookup(locale.value, key) !== undefined

const n = (value: number) => value.toLocaleString(locale.value)

function setLocale(code: string) {
  if (isLocale(code)) locale.value = code
}

const locales = computed(() => LOCALES)

export const useI18n = () => ({ t, te, n, locale, locales, setLocale })

/** `<i18n-t keypath="…" tag="p">`: the string of `keypath` with its placeholders filled by the slots of their names. */
export const I18nT = defineComponent({
  props: { keypath: { type: String, required: true }, tag: { type: String as PropType<string>, default: 'span' } },
  setup(props, { slots }) {
    return () =>
      h(
        props.tag,
        parts(message(props.keypath)).map((part, i) => (i % 2 ? (slots[part]?.() ?? `{${part}}`) : part)),
      )
  },
})
