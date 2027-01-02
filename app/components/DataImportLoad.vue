<!-- Step 3 of the data import wizard: load options, then the progress and the summary of the import -->
<script setup lang="ts">
// Step 3 of the data import wizard: load options, then the progress and the summary of the import
import type { DataImport } from '~/composables/data-import'

const props = defineProps<{ wizard: DataImport }>()

const { t, te, locale } = useI18n()
// Notes of the target's dialect, from its engine's locale file (engines/<name>/locales).
const note = (kind: 'upsertHints' | 'notes') => {
  const key = `dataImport.${kind}.${targetDialect.value}`
  return te(key) ? t(key) : undefined
}
const {
  running,
  summary,
  strategy,
  allowed,
  isNew,
  mapped,
  keys,
  toggleKey,
  targetDialect,
  onError,
  atomic,
  canAtomic,
  batchSize,
  maxBatch,
  progress,
  alertColor,
} = props.wizard

const strategyItems = computed(() =>
  (['append', 'truncate', 'upsert'] as const).map((value) => ({
    value,
    label: t(`dataImport.${value}`),
    description: allowed.value.includes(value)
      ? t(`dataImport.${value}Hint`)
      : t(isNew.value ? 'dataImport.newTableAppendOnly' : 'dataImport.upsertUnavailable'),
    disabled: !allowed.value.includes(value),
  })),
)
</script>

<template>
  <template v-if="!running && !summary">
    <URadioGroup v-model="strategy" :items="strategyItems" />
    <UFormField v-if="strategy === 'upsert'" :label="t('dataImport.keys')">
      <div class="flex flex-wrap gap-x-4 gap-y-1">
        <UCheckbox
          v-for="c in mapped"
          :key="c.name"
          :model-value="keys.includes(c.name)"
          :label="c.name"
          @update:model-value="toggleKey(c.name)"
        />
      </div>
      <p v-if="note('upsertHints')" class="mt-1 text-xs text-muted">{{ note('upsertHints') }}</p>
    </UFormField>
    <UCheckbox
      v-if="canAtomic"
      v-model="atomic"
      :label="t('dataImport.atomic')"
      :description="t('dataImport.atomicHint')"
    />
    <UFormField :label="t('dataImport.onError')">
      <URadioGroup
        v-model="onError"
        :disabled="atomic && canAtomic"
        :items="[
          { label: t('dataImport.onErrorStop'), value: 'stop' },
          { label: t('dataImport.onErrorSkip'), value: 'skip' },
        ]"
      />
    </UFormField>
    <UFormField :label="t('dataImport.batchSize')">
      <UInputNumber v-model="batchSize" :min="1" :max="maxBatch" :step="100" :step-snapping="false" class="w-40" />
    </UFormField>
    <p v-if="note('notes')" class="text-sm text-muted">{{ note('notes') }}</p>
  </template>
  <template v-if="running">
    <TransferProgress
      :progress="progress?.source"
      :text="progress ? t('dataImport.progress', { ...progress }) : ''"
      class="text-sm"
    />
  </template>
  <UAlert
    v-if="summary"
    :color="alertColor"
    variant="subtle"
    :title="t('dataImport.summary', { ...summary, duration: formatDuration(summary.durationMs) })"
  >
    <template v-if="summary.cancelled || summary.error || summary.errors.length" #description>
      <p v-if="summary.unconfirmed !== undefined">
        {{ t('dataImport.commitUnknown', { n: summary.unconfirmed.toLocaleString(locale) }, summary.unconfirmed) }}
      </p>
      <p v-else-if="summary.cancelled">
        {{ t(atomic && canAtomic ? 'dataImport.rolledBack' : 'dataImport.cancelled') }}
      </p>
      <p v-else-if="summary.error && atomic && canAtomic">{{ t('dataImport.rolledBack') }}</p>
      <p v-if="summary.error">{{ summary.error }}</p>
      <ul v-if="summary.errors.length" class="list-disc pl-5">
        <li v-for="(e, i) in summary.errors" :key="i">{{ e }}</li>
      </ul>
    </template>
  </UAlert>
</template>
