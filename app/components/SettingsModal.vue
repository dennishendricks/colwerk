<!-- Settings dialog: options kept in the data directory, each change saved at once -->
<script setup lang="ts">
// Settings chosen once and kept in the data directory; each change is saved at once
import type { CsvOptions } from '#core'
import { isValidPattern, type MaskMethod, maskMethods, type MaskRule } from '~~/core/mcp/masking.ts'
import { HISTORY_LIMITS } from '~~/core/data/history.ts'
import { type SettingsSection, settingsSections } from '~/composables/settings'
import tailwindColors from 'tailwindcss/colors'
import {
  accentPalettes,
  type ColorOptions,
  defaultColorOptions,
  DISPLAY_TEXT_MAX,
  type DisplayOptions,
  type EditorOptions,
  editorWhitespaces,
  fixedDecimals,
  neutralPalettes,
  notifyAfterSeconds,
  primaryPalettes,
  queryRowLimits,
  queryTimeouts,
  type SettingsPatch,
  sqlExpressionWidths,
  type SqlFormatOptions,
} from '~~/core/data/settings.ts'

const open = defineModel<boolean>('open', { default: false })
const section = defineModel<SettingsSection>('section', { default: 'general' })
const emit = defineEmits<{ audit: [] }>()

const { t } = useI18n()
const { settings, save } = useSettings()
const { names: lintNames, writes: lintWrites } = useLintSettings()

// Sections of the sidebar; only the chosen one is shown, so the dialog stays short as settings grow
const sections = computed(() =>
  settingsSections.map((s) => ({
    label: t(`settings.${s.id}`),
    icon: s.icon,
    active: section.value === s.id,
    onSelect: () => (section.value = s.id),
  })),
)

const delimiters = computed(() => [
  { label: t('settings.delimiterSemicolon'), value: ';' },
  { label: t('settings.delimiterComma'), value: ',' },
  { label: t('settings.delimiterTab'), value: '\t' },
  { label: t('settings.delimiterPipe'), value: '|' },
])
const quotes = computed(() => [
  { label: t('settings.quoteDouble'), value: '"' },
  { label: t('settings.quoteSingle'), value: "'" },
])
const escapes = computed(() => [
  { label: t('settings.escapeDouble'), value: 'double' },
  { label: t('settings.escapeBackslash'), value: 'backslash' },
])
const encodings = computed(() => [
  { label: t('settings.encodingUtf8Bom'), value: 'utf-8-bom' },
  { label: 'UTF-8', value: 'utf-8' },
  { label: 'UTF-16 LE', value: 'utf-16le' },
  { label: 'Windows-1252', value: 'windows-1252' },
])

const cases = computed(() => [
  { label: t('settings.casePreserve'), value: 'preserve' },
  { label: t('settings.caseUpper'), value: 'upper' },
  { label: t('settings.caseLower'), value: 'lower' },
])
const caseFields = computed(
  () =>
    [
      { key: 'keywordCase', label: t('settings.keywordCase') },
      { key: 'functionCase', label: t('settings.functionCase') },
      { key: 'dataTypeCase', label: t('settings.dataTypeCase') },
      { key: 'identifierCase', label: t('settings.identifierCase') },
    ] as const,
)
const indents = computed(() => [
  { label: t('settings.indentSpaces', { n: 4 }), value: 'spaces4' },
  { label: t('settings.indentSpaces', { n: 2 }), value: 'spaces2' },
  { label: t('settings.indentTab'), value: 'tab' },
])
const logicalNewlines = computed(() => [
  { label: t('settings.logicalBefore'), value: 'before' },
  { label: t('settings.logicalAfter'), value: 'after' },
])
const commaStyles = computed(() => [
  { label: t('settings.commasLeading'), value: 'leading' },
  { label: t('settings.commasTrailing'), value: 'trailing' },
])

const setEditor = <K extends keyof EditorOptions>(key: K, value: EditorOptions[K]) =>
  update({ editor: { [key]: value } })

// The reset button is disabled while the colors are Colwerk's own.
const colorsDefault = computed(() =>
  (Object.keys(defaultColorOptions) as (keyof ColorOptions)[]).every(
    (k) => settings.value.colors[k] === defaultColorOptions[k],
  ),
)
const paletteItems = (palettes: readonly string[]) =>
  palettes.map((p) => ({ label: p === 'brand' ? 'Colwerk' : p[0]!.toUpperCase() + p.slice(1), value: p }))
const colorFields = computed(() =>
  [
    {
      key: 'primary',
      label: t('settings.colorPrimary'),
      hint: t('settings.colorPrimaryHint'),
      palettes: primaryPalettes,
    },
    {
      key: 'neutral',
      label: t('settings.colorNeutral'),
      hint: t('settings.colorNeutralHint'),
      palettes: neutralPalettes,
    },
    { key: 'keyword', label: t('settings.colorKeyword'), palettes: accentPalettes },
    { key: 'string', label: t('settings.colorString'), palettes: accentPalettes },
    { key: 'number', label: t('settings.colorNumber'), palettes: accentPalettes },
    { key: 'type', label: t('settings.colorType'), palettes: accentPalettes },
  ].map((f) => ({ ...f, key: f.key as keyof ColorOptions, items: paletteItems(f.palettes) })),
)
// Shade 500 of a palette as the swatch; the brand palette is defined in main.css.
const swatch = (palette: unknown) =>
  palette === 'brand'
    ? 'var(--color-brand-500)'
    : (tailwindColors[palette as keyof typeof tailwindColors] as Record<number, string> | undefined)?.[500]

const setColor = <K extends keyof ColorOptions>(key: K, value: ColorOptions[K]) => update({ colors: { [key]: value } })

const dateFormatItems = computed(() => [
  { label: t('settings.dateFormatIso'), value: 'iso' },
  { label: t('settings.dateFormatLocale'), value: 'locale' },
  { label: t('settings.dateFormatCustom'), value: 'custom' },
])
const patternFields = computed(
  () =>
    [
      { key: 'datePattern', label: t('settings.datePattern') },
      { key: 'timePattern', label: t('settings.timePattern') },
      { key: 'timestampPattern', label: t('settings.timestampPattern') },
    ] as const,
)
const timeZoneItems = computed(() => [
  { label: t('settings.timeZoneUtc'), value: 'utc' },
  { label: t('settings.timeZoneLocal'), value: 'local' },
])
const numberFormatItems = computed(() => [
  { label: t('settings.numberFormatPlain'), value: 'plain' },
  { label: t('settings.numberFormatLocale'), value: 'locale' },
])
const nullItems = computed(() => [
  { label: t('settings.nullItalic'), value: 'italic' },
  { label: t('settings.nullEmpty'), value: 'empty' },
  { label: t('settings.nullCustom'), value: 'custom' },
])
const whitespaceItems = computed(() =>
  editorWhitespaces.map((w) => ({ label: t(`settings.whitespace.${w}`), value: w })),
)

const densityItems = computed(() => [
  { label: t('settings.densityNormal'), value: 'normal' },
  { label: t('settings.densityCompact'), value: 'compact' },
])

const setDisplay = <K extends keyof DisplayOptions>(key: K, value: DisplayOptions[K]) =>
  update({ display: { [key]: value } })
// Patterns and the NULL text are saved when the field is left; an empty one keeps the stored value.
const setDisplayText = (key: 'datePattern' | 'timePattern' | 'timestampPattern' | 'nullText', e: Event) => {
  const value = (e.target as HTMLInputElement).value
  if (value && value !== settings.value.display[key]) setDisplay(key, value)
}

const setCsv = <K extends keyof CsvOptions>(key: K, value: CsvOptions[K]) => update({ csv: { [key]: value } })

const setSqlFormat = <K extends keyof SqlFormatOptions>(key: K, value: SqlFormatOptions[K]) =>
  update({ sqlFormat: { [key]: value } })

const setHistoryLimit = (limit: number) => update({ history: { limit } })

const methodItems = computed(() => maskMethods.map((m) => ({ label: t(`settings.maskMethods.${m}`), value: m })))

const setRules = (rules: MaskRule[]) => update({ masking: { rules } })
const setRule = (id: string, change: Partial<MaskRule>) =>
  setRules(settings.value.masking.rules.map((r) => (r.id === id ? { ...r, ...change } : r)))
const removeRule = (id: string) => setRules(settings.value.masking.rules.filter((r) => r.id !== id))

const newPattern = ref('')
const newMethod = ref<MaskMethod>('redact')
const newPatternInvalid = computed(() => !!newPattern.value.trim() && !isValidPattern(newPattern.value.trim()))
async function addRule() {
  const pattern = newPattern.value.trim()
  if (!isValidPattern(pattern)) return
  await setRules([
    ...settings.value.masking.rules,
    { id: crypto.randomUUID(), pattern, method: newMethod.value, enabled: true },
  ])
  newPattern.value = ''
}

// Settings rows: label and description on the left, the control at a fixed width on the right
const fieldUi = { root: 'place-items-center gap-6 py-3', wrapper: 'min-w-0 flex-1', container: 'w-64 shrink-0' }

async function update(patch: SettingsPatch) {
  try {
    await save(patch)
  } catch (e) {
    toastError(t('settings.saveFailed'), e)
  }
}
</script>

<template>
  <UModal v-model:open="open" :title="t('settings.title')" :ui="{ content: 'max-w-3xl' }">
    <template #body>
      <div class="flex min-h-[28rem] gap-6">
        <UNavigationMenu :items="sections" orientation="vertical" class="w-44 shrink-0" />
        <div class="min-w-0 flex-1">
          <section v-if="section === 'general'" class="space-y-8">
            <div>
              <h3 class="font-semibold">{{ t('settings.editor') }}</h3>
              <p class="mt-1 text-sm text-muted">{{ t('settings.editorHint') }}</p>
              <div class="mt-2 divide-y divide-default">
                <UFormField
                  :label="t('settings.rowLimit')"
                  :description="t('settings.rowLimitHint')"
                  orientation="horizontal"
                  :ui="fieldUi"
                >
                  <UInputNumber
                    :model-value="settings.editor.rowLimit"
                    :min="queryRowLimits.min"
                    :max="queryRowLimits.max"
                    :step="100"
                    :step-snapping="false"
                    class="w-full"
                    @update:model-value="(v) => v != null && setEditor('rowLimit', v)"
                  />
                </UFormField>
                <UFormField
                  :label="t('settings.timeout')"
                  :description="t('settings.timeoutHint')"
                  orientation="horizontal"
                  :ui="fieldUi"
                >
                  <UInputNumber
                    :model-value="settings.editor.timeout"
                    :min="queryTimeouts.min"
                    :max="queryTimeouts.max"
                    :step="10"
                    :step-snapping="false"
                    class="w-full"
                    @update:model-value="(v) => v != null && setEditor('timeout', v)"
                  />
                </UFormField>
                <UFormField
                  :label="t('settings.whitespace.label')"
                  :description="t('settings.whitespace.hint')"
                  orientation="horizontal"
                  :ui="fieldUi"
                >
                  <USelect
                    :model-value="settings.editor.whitespace"
                    :items="whitespaceItems"
                    class="w-full"
                    @update:model-value="(v) => setEditor('whitespace', v as EditorOptions['whitespace'])"
                  />
                </UFormField>
                <div class="space-y-3 py-3">
                  <UCheckbox v-model="lintNames" :label="t('lint.checkNames')" />
                  <UCheckbox v-model="lintWrites" :label="t('lint.checkWrites')" />
                  <UCheckbox
                    :model-value="settings.editor.wrapLines"
                    :label="t('settings.wrapLines')"
                    @update:model-value="(v) => setEditor('wrapLines', !!v)"
                  />
                  <UCheckbox
                    :model-value="settings.editor.selectionMatches"
                    :label="t('settings.selectionMatches')"
                    @update:model-value="(v) => setEditor('selectionMatches', !!v)"
                  />
                  <UCheckbox
                    :model-value="settings.editor.hoverInfo"
                    :label="t('settings.hoverInfo')"
                    @update:model-value="(v) => setEditor('hoverInfo', !!v)"
                  />
                </div>
                <UFormField
                  :label="t('settings.notify')"
                  :description="t('settings.notifyHint')"
                  orientation="horizontal"
                  :ui="fieldUi"
                >
                  <div class="flex items-center gap-3">
                    <USwitch
                      :model-value="settings.editor.notify"
                      :aria-label="t('settings.notify')"
                      @update:model-value="(v) => setEditor('notify', v)"
                    />
                    <UInputNumber
                      :model-value="settings.editor.notifyAfter"
                      :min="notifyAfterSeconds.min"
                      :max="notifyAfterSeconds.max"
                      :step-snapping="false"
                      :disabled="!settings.editor.notify"
                      :aria-label="t('settings.notifyAfter')"
                      class="w-full"
                      @update:model-value="(v) => v != null && setEditor('notifyAfter', v)"
                    />
                  </div>
                </UFormField>
              </div>
            </div>
            <div>
              <div class="flex items-center justify-between gap-4">
                <h3 class="font-semibold">{{ t('settings.colors') }}</h3>
                <UButton
                  icon="i-lucide-rotate-ccw"
                  color="neutral"
                  variant="ghost"
                  size="sm"
                  :label="t('settings.colorsReset')"
                  :disabled="colorsDefault"
                  @click="update({ colors: defaultColorOptions })"
                />
              </div>
              <p class="mt-1 text-sm text-muted">{{ t('settings.colorsHint') }}</p>
              <div class="mt-2 divide-y divide-default">
                <UFormField
                  v-for="f in colorFields"
                  :key="f.key"
                  :label="f.label"
                  :description="f.hint"
                  orientation="horizontal"
                  :ui="fieldUi"
                >
                  <USelect
                    :model-value="settings.colors[f.key]"
                    :items="f.items"
                    class="w-full"
                    @update:model-value="(v) => setColor(f.key, v as ColorOptions[typeof f.key])"
                  >
                    <template #leading="{ modelValue }">
                      <span class="block size-3 rounded-full" :style="{ backgroundColor: swatch(modelValue) }" />
                    </template>
                    <template #item-leading="{ item }">
                      <span class="block size-3 rounded-full" :style="{ backgroundColor: swatch(item.value) }" />
                    </template>
                  </USelect>
                </UFormField>
              </div>
            </div>
            <div>
              <h3 class="font-semibold">{{ t('settings.history') }}</h3>
              <p class="mt-1 text-sm text-muted">{{ t('settings.historyHint') }}</p>
              <div class="mt-2 divide-y divide-default">
                <UFormField
                  :label="t('settings.historyLimit')"
                  :description="t('settings.historyLimitHint')"
                  orientation="horizontal"
                  :ui="fieldUi"
                >
                  <UInputNumber
                    :model-value="settings.history.limit"
                    :min="HISTORY_LIMITS.min"
                    :max="HISTORY_LIMITS.max"
                    class="w-full"
                    @update:model-value="(v) => v != null && setHistoryLimit(v)"
                  />
                </UFormField>
              </div>
            </div>
          </section>
          <section v-else-if="section === 'display'">
            <h3 class="font-semibold">{{ t('settings.display') }}</h3>
            <p class="mt-1 text-sm text-muted">{{ t('settings.displayHint') }}</p>
            <div class="mt-2 divide-y divide-default">
              <UFormField
                :label="t('settings.dateFormat')"
                :description="settings.display.dateFormat === 'custom' ? t('settings.patternHint') : undefined"
                orientation="horizontal"
                :ui="fieldUi"
              >
                <USelect
                  :model-value="settings.display.dateFormat"
                  :items="dateFormatItems"
                  class="w-full"
                  @update:model-value="(v) => setDisplay('dateFormat', v as DisplayOptions['dateFormat'])"
                />
              </UFormField>
              <template v-if="settings.display.dateFormat === 'custom'">
                <UFormField
                  v-for="f in patternFields"
                  :key="f.key"
                  :label="f.label"
                  orientation="horizontal"
                  :ui="fieldUi"
                >
                  <UInput
                    :model-value="settings.display[f.key]"
                    :maxlength="DISPLAY_TEXT_MAX"
                    class="w-full font-mono"
                    @change="(e: Event) => setDisplayText(f.key, e)"
                  />
                </UFormField>
              </template>
              <UFormField
                :label="t('settings.timeZone')"
                :description="t('settings.timeZoneHint')"
                orientation="horizontal"
                :ui="fieldUi"
              >
                <USelect
                  :model-value="settings.display.timeZone"
                  :items="timeZoneItems"
                  class="w-full"
                  @update:model-value="(v) => setDisplay('timeZone', v as DisplayOptions['timeZone'])"
                />
              </UFormField>
              <UFormField :label="t('settings.numberFormat')" orientation="horizontal" :ui="fieldUi">
                <USelect
                  :model-value="settings.display.numberFormat"
                  :items="numberFormatItems"
                  class="w-full"
                  @update:model-value="(v) => setDisplay('numberFormat', v as DisplayOptions['numberFormat'])"
                />
              </UFormField>
              <UFormField
                :label="t('settings.decimals')"
                :description="t('settings.decimalsHint')"
                orientation="horizontal"
                :ui="fieldUi"
              >
                <UInputNumber
                  :model-value="settings.display.decimals ?? undefined"
                  :min="fixedDecimals.min"
                  :max="fixedDecimals.max"
                  class="w-full"
                  @update:model-value="(v) => setDisplay('decimals', v ?? null)"
                />
              </UFormField>
              <UFormField :label="t('settings.nullDisplay')" orientation="horizontal" :ui="fieldUi">
                <USelect
                  :model-value="settings.display.nullDisplay"
                  :items="nullItems"
                  class="w-full"
                  @update:model-value="(v) => setDisplay('nullDisplay', v as DisplayOptions['nullDisplay'])"
                />
              </UFormField>
              <UFormField
                v-if="settings.display.nullDisplay === 'custom'"
                :label="t('settings.nullText')"
                orientation="horizontal"
                :ui="fieldUi"
              >
                <UInput
                  :model-value="settings.display.nullText"
                  :maxlength="DISPLAY_TEXT_MAX"
                  class="w-full font-mono"
                  @change="(e: Event) => setDisplayText('nullText', e)"
                />
              </UFormField>
              <UFormField :label="t('settings.density')" orientation="horizontal" :ui="fieldUi">
                <USelect
                  :model-value="settings.display.density"
                  :items="densityItems"
                  class="w-full"
                  @update:model-value="(v) => setDisplay('density', v as DisplayOptions['density'])"
                />
              </UFormField>
              <UCheckbox
                :model-value="settings.display.zebra"
                :label="t('settings.zebra')"
                class="py-3"
                @update:model-value="(v) => setDisplay('zebra', v === true)"
              />
            </div>
          </section>
          <section v-else-if="section === 'csv'">
            <h3 class="font-semibold">{{ t('settings.csv') }}</h3>
            <p class="mt-1 text-sm text-muted">{{ t('settings.csvHint') }}</p>
            <div class="mt-2 divide-y divide-default">
              <UFormField :label="t('settings.delimiter')" orientation="horizontal" :ui="fieldUi">
                <USelect
                  :model-value="settings.csv.delimiter"
                  :items="delimiters"
                  class="w-full"
                  @update:model-value="(v) => setCsv('delimiter', v as CsvOptions['delimiter'])"
                />
              </UFormField>
              <UFormField :label="t('settings.encoding')" orientation="horizontal" :ui="fieldUi">
                <USelect
                  :model-value="settings.csv.encoding"
                  :items="encodings"
                  class="w-full"
                  @update:model-value="(v) => setCsv('encoding', v as CsvOptions['encoding'])"
                />
              </UFormField>
              <UFormField :label="t('settings.quote')" orientation="horizontal" :ui="fieldUi">
                <USelect
                  :model-value="settings.csv.quote"
                  :items="quotes"
                  class="w-full"
                  @update:model-value="(v) => setCsv('quote', v as CsvOptions['quote'])"
                />
              </UFormField>
              <UFormField :label="t('settings.escape')" orientation="horizontal" :ui="fieldUi">
                <USelect
                  :model-value="settings.csv.escape"
                  :items="escapes"
                  class="w-full"
                  @update:model-value="(v) => setCsv('escape', v as CsvOptions['escape'])"
                />
              </UFormField>
              <UCheckbox
                :model-value="settings.csv.escapeFormulas"
                :label="t('settings.escapeFormulas')"
                :description="t('settings.escapeFormulasHelp')"
                class="py-3"
                @update:model-value="(v) => setCsv('escapeFormulas', v === true)"
              />
            </div>
          </section>
          <section v-else-if="section === 'sqlFormat'">
            <h3 class="font-semibold">{{ t('settings.sqlFormat') }}</h3>
            <p class="mt-1 text-sm text-muted">{{ t('settings.sqlFormatHint') }}</p>
            <div class="mt-2 divide-y divide-default">
              <UFormField v-for="f in caseFields" :key="f.key" :label="f.label" orientation="horizontal" :ui="fieldUi">
                <USelect
                  :model-value="settings.sqlFormat[f.key]"
                  :items="cases"
                  class="w-full"
                  @update:model-value="(v) => setSqlFormat(f.key, v as SqlFormatOptions[typeof f.key])"
                />
              </UFormField>
              <UFormField :label="t('settings.indent')" orientation="horizontal" :ui="fieldUi">
                <USelect
                  :model-value="settings.sqlFormat.indent"
                  :items="indents"
                  class="w-full"
                  @update:model-value="(v) => setSqlFormat('indent', v as SqlFormatOptions['indent'])"
                />
              </UFormField>
              <UFormField :label="t('settings.commas')" orientation="horizontal" :ui="fieldUi">
                <USelect
                  :model-value="settings.sqlFormat.commas"
                  :items="commaStyles"
                  class="w-full"
                  @update:model-value="(v) => setSqlFormat('commas', v as SqlFormatOptions['commas'])"
                />
              </UFormField>
              <UFormField :label="t('settings.logicalOperatorNewline')" orientation="horizontal" :ui="fieldUi">
                <USelect
                  :model-value="settings.sqlFormat.logicalOperatorNewline"
                  :items="logicalNewlines"
                  class="w-full"
                  @update:model-value="
                    (v) => setSqlFormat('logicalOperatorNewline', v as SqlFormatOptions['logicalOperatorNewline'])
                  "
                />
              </UFormField>
              <UFormField
                :label="t('settings.expressionWidth')"
                :description="t('settings.expressionWidthHint')"
                orientation="horizontal"
                :ui="fieldUi"
              >
                <UInputNumber
                  :model-value="settings.sqlFormat.expressionWidth"
                  :min="sqlExpressionWidths.min"
                  :max="sqlExpressionWidths.max"
                  class="w-full"
                  @update:model-value="(v) => v != null && setSqlFormat('expressionWidth', v)"
                />
              </UFormField>
              <UCheckbox
                :model-value="settings.sqlFormat.bangNotEqual"
                :label="t('settings.bangNotEqual')"
                class="py-3"
                @update:model-value="(v) => setSqlFormat('bangNotEqual', v === true)"
              />
            </div>
          </section>
          <section v-else-if="section === 'masking'" class="space-y-3">
            <h3 class="font-semibold">{{ t('settings.masking') }}</h3>
            <p class="text-sm text-muted">{{ t('settings.maskingHint') }}</p>
            <ul class="divide-y divide-default">
              <li v-for="rule in settings.masking.rules" :key="rule.id" class="flex items-center gap-3 py-1.5">
                <USwitch
                  :model-value="rule.enabled"
                  :aria-label="t('settings.maskEnabled')"
                  @update:model-value="(v) => setRule(rule.id, { enabled: v })"
                />
                <div class="min-w-0 flex-1">
                  <div v-if="rule.builtin" class="text-sm">{{ t(`settings.maskRules.${rule.id}`) }}</div>
                  <code class="block truncate text-xs text-muted" :title="rule.pattern">{{ rule.pattern }}</code>
                </div>
                <USelect
                  :model-value="rule.method"
                  :items="methodItems"
                  :aria-label="t('settings.maskMethod')"
                  size="sm"
                  class="w-40"
                  @update:model-value="(v) => setRule(rule.id, { method: v as MaskMethod })"
                />
                <UButton
                  v-if="!rule.builtin"
                  icon="i-lucide-trash-2"
                  color="neutral"
                  variant="ghost"
                  size="sm"
                  :aria-label="t('settings.maskRemove')"
                  @click="removeRule(rule.id)"
                />
                <span v-else class="w-8" />
              </li>
            </ul>
            <form class="flex items-start gap-2" @submit.prevent="addRule">
              <UFormField :error="newPatternInvalid ? t('settings.maskPatternInvalid') : undefined" class="flex-1">
                <UInput
                  v-model="newPattern"
                  :placeholder="t('settings.maskPatternPlaceholder')"
                  :aria-label="t('settings.maskPattern')"
                  class="w-full font-mono"
                />
              </UFormField>
              <USelect v-model="newMethod" :items="methodItems" :aria-label="t('settings.maskMethod')" class="w-40" />
              <UButton
                type="submit"
                icon="i-lucide-plus"
                :label="t('settings.maskAdd')"
                :disabled="!newPattern.trim() || newPatternInvalid"
              />
            </form>
          </section>
          <SettingsMcp v-else-if="section === 'mcp'" @audit="emit('audit')" />
        </div>
      </div>
    </template>
  </UModal>
</template>
