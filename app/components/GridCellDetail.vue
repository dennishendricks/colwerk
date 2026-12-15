<!-- Modal with the full value of one grid cell and a button to copy it -->
<script setup lang="ts">
// Modal with the full value of one grid cell and a button to copy it.
// `cut`: the value is still cut by the server (core/session/result-limits.ts) while its full value is fetched.
import type { CellValue, CutCell, ResultColumn } from '#core'

defineProps<{ detail?: { column: ResultColumn; value: CellValue; cut?: CutCell } }>()
const emit = defineEmits<{ copy: [value: CellValue] }>()
const open = defineModel<boolean>('open', { default: false })
const { t, locale } = useI18n()
</script>

<template>
  <UModal
    v-model:open="open"
    :title="detail?.column.name"
    :description="detail?.column.type"
    :ui="{ content: 'max-w-3xl' }"
  >
    <template #body>
      <p v-if="detail?.cut" class="mb-2 text-xs text-muted">
        {{ t('grid.cutValue', { n: detail.cut.length.toLocaleString(locale) }) }}
      </p>
      <span v-if="detail?.value === null" class="font-mono text-xs italic text-dimmed">NULL</span>
      <pre v-else-if="detail" class="font-mono text-xs whitespace-pre-wrap wrap-anywhere">{{
        detailText(detail.value)
      }}</pre>
    </template>
    <template #footer>
      <UButton
        :label="t('common.copy')"
        icon="i-lucide-copy"
        color="neutral"
        variant="outline"
        @click="emit('copy', detail!.value)"
      />
    </template>
  </UModal>
</template>
