<!-- Footer of a query tab's result: export format and scope, INSERT target, save, copy and the read-only reason -->
<script setup lang="ts">
// Footer of a query tab's result: export format and scope, INSERT target, save, copy and the read-only reason
import type { ExportFormat } from '#core'
import { type Compression, isCompressible } from '~~/core/transfer/file-formats.ts'
import type { EditBlock } from '~/utils/table-edit'
import type { TabRun } from '~/composables/tab-run'

defineProps<{
  run: TabRun
  truncated?: boolean
  scopeItems: { label: string; value: string; disabled?: boolean }[]
  copyItems: { label: string; onSelect: () => void }[]
  readOnly?: { block: EditBlock; columns?: string[] }
  /** Columns that masking would mask in the export. */
  maskedColumns: string[]
}>()
const emit = defineEmits<{ download: [] }>()
const format = defineModel<ExportFormat>('format', { required: true })
const compression = defineModel<Compression | 'none'>('compression', { required: true })
const scope = defineModel<'shown' | 'full'>('scope', { required: true })
const table = defineModel<string>('table', { required: true })
const batch = defineModel<number>('batch', { required: true })
const mask = defineModel<boolean>('mask', { required: true })

const { t } = useI18n()

const formatItems = [
  { label: 'CSV', value: 'csv' },
  { label: 'Parquet', value: 'parquet' },
  { label: 'Excel (XLSX)', value: 'xlsx' },
  { label: 'JSON', value: 'json' },
  { label: 'NDJSON', value: 'ndjson' },
  { label: 'Markdown', value: 'markdown' },
  { label: 'SQL INSERT', value: 'insert' },
]
const compressionItems = computed(() => [
  { label: t('query.compressionNone'), value: 'none' },
  { label: 'gzip (.gz)', value: 'gzip' },
  { label: 'Zstandard (.zst)', value: 'zstd' },
])
</script>

<template>
  <div
    class="flex flex-wrap items-center gap-2 border-t border-default px-3 py-1.5 text-xs text-muted"
    data-tour="export"
  >
    <span>{{ t('query.export') }}</span>
    <USelect v-model="format" :items="formatItems" :aria-label="t('query.exportFormat')" size="xs" class="w-36" />
    <USelect
      v-if="isCompressible(format)"
      v-model="compression"
      :items="compressionItems"
      :aria-label="t('query.compression')"
      :title="t('query.compression')"
      size="xs"
      class="w-36"
    />
    <USelect
      v-if="truncated"
      v-model="scope"
      :items="scopeItems"
      :aria-label="t('query.exportScope')"
      size="xs"
      class="w-72"
    />
    <template v-if="format === 'insert'">
      <UInput
        v-model="table"
        :aria-label="t('query.insertTable')"
        :placeholder="t('query.insertTable')"
        size="xs"
        class="w-44"
      />
      <UInputNumber
        v-model="batch"
        :min="1"
        :max="10000"
        :aria-label="t('query.batchSize')"
        :title="t('query.batchSize')"
        size="xs"
        class="w-28"
      />
    </template>
    <UCheckbox
      v-model="mask"
      size="xs"
      :label="t('query.maskPii')"
      :title="
        maskedColumns.length ? t('query.maskPiiColumns', { columns: maskedColumns.join(', ') }) : t('query.maskPiiNone')
      "
    />
    <UButton
      icon="i-lucide-download"
      size="xs"
      variant="soft"
      :label="t('query.saveAs')"
      :loading="!!run.exporting"
      :disabled="run.running"
      @click="emit('download')"
    />
    <UDropdownMenu :items="copyItems">
      <UButton icon="i-lucide-clipboard-copy" size="xs" variant="ghost" color="neutral" :label="t('query.copyAs')" />
    </UDropdownMenu>
    <span
      v-if="readOnly"
      class="ml-auto flex items-center gap-1"
      :title="t(`grid.readOnlyReasons.${readOnly.block}`, { columns: readOnly.columns?.join(', ') ?? '' })"
    >
      <UIcon name="i-lucide-lock" />{{ t('grid.readOnly') }}
    </span>
  </div>
</template>
