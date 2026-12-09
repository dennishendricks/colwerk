<!-- Badge of where a column's statistics come from: the catalog, a sample or both, with the reading as tooltip -->
<script setup lang="ts">
import type { ColumnStats } from '#core'

defineProps<{ source: ColumnStats['source'] }>()
const { t } = useI18n()
const colors = { catalog: 'success', mixed: 'info', sample: 'warning' } as const
</script>

<template>
  <UTooltip :text="t(`stats.sourceHint.${source}`)">
    <UBadge :label="t(`stats.source.${source}`)" :color="colors[source]" variant="subtle" size="sm" />
  </UTooltip>
</template>
