<!-- Column statistics of a table of the schema tree: NULL share, distinct values, min/max and the most frequent
     values per column, from the catalog statistics or a small sample; never reads the whole table -->
<script setup lang="ts">
import type { CellValue, TableStats } from '#core'
import { cellText } from '~~/core/values/model.ts'

const open = defineModel<boolean>('open', { default: false })
const props = defineProps<{ connectionId: string; database?: string; schema: string; table: string }>()

const { t, locale } = useI18n()

const stats = ref<TableStats>()
const error = ref<string>()
watch(
  open,
  async (v) => {
    if (!v) return
    stats.value = error.value = undefined
    try {
      stats.value = await api<TableStats>(`/api/connections/${props.connectionId}/stats`, {
        method: 'POST',
        body: { schema: props.schema, table: props.table, database: props.database },
      })
    } catch (e) {
      error.value = errorMessage(e)
    }
  },
  { immediate: true },
)

const number = (n: number | null) => (n === null ? '–' : n.toLocaleString(locale.value))
const percent = (n: number | null) =>
  n === null ? '–' : `${(n * 100).toLocaleString(locale.value, { maximumFractionDigits: 1 })} %`
const text = (v: CellValue) => (v === null ? '' : cellText(v))
const date = (iso: string) => new Date(iso).toLocaleString(locale.value, { dateStyle: 'medium', timeStyle: 'short' })

const description = computed(() => {
  const s = stats.value
  if (!s) return t('stats.loading')
  return [
    s.rows === null ? undefined : t('stats.rows', { n: number(s.rows) }),
    s.analyzedAt ? t('stats.analyzedAt', { date: date(s.analyzedAt) }) : undefined,
    s.sample ? t(`stats.sample.${s.sample.method}`, { n: number(s.sample.rows) }) : undefined,
  ]
    .filter(Boolean)
    .join(' · ')
})
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('stats.title', { name: table })"
    :description="description"
    :ui="{ content: 'max-w-5xl' }"
  >
    <template #body>
      <div class="space-y-3 text-sm" data-tour="table-stats">
        <p v-if="error" class="text-error">{{ error }}</p>
        <p v-else-if="!stats" class="flex items-center gap-2 text-muted">
          <UIcon name="i-lucide-loader-circle" class="animate-spin" />{{ t('stats.loading') }}
        </p>
        <template v-else>
          <UAlert
            v-if="stats.gatherStats"
            data-tour="stats-gather"
            icon="i-lucide-info"
            color="neutral"
            variant="subtle"
            :title="t('stats.noCatalog')"
          >
            <template #description>
              {{ t('stats.gatherHint') }}
              <code class="mt-1 block font-mono text-xs select-all">{{ stats.gatherStats }}</code>
            </template>
          </UAlert>
          <div class="overflow-x-auto">
            <table class="w-full text-left">
              <thead class="text-xs text-muted">
                <tr>
                  <th class="py-1 pr-3 font-medium">{{ t('stats.column') }}</th>
                  <th class="py-1 pr-3 text-right font-medium">NULL</th>
                  <th class="py-1 pr-3 text-right font-medium">{{ t('profile.distinct') }}</th>
                  <th class="py-1 pr-3 font-medium">{{ t('profile.min') }}</th>
                  <th class="py-1 pr-3 font-medium">{{ t('profile.max') }}</th>
                  <th class="py-1 pr-3 font-medium">{{ t('profile.top') }}</th>
                  <th class="py-1 font-medium">{{ t('stats.sourceTitle') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(c, i) in stats.columns" :key="c.name" class="border-t border-default align-top">
                  <td class="py-1 pr-3">
                    <div class="font-mono text-xs">{{ c.name }}</div>
                    <div class="text-xs text-muted">{{ c.type }}</div>
                  </td>
                  <td class="py-1 pr-3 text-right tabular-nums">{{ percent(c.nullFraction) }}</td>
                  <td class="py-1 pr-3 text-right tabular-nums">{{ number(c.distinct) }}</td>
                  <td class="max-w-40 truncate py-1 pr-3 font-mono text-xs" :title="text(c.min)">{{ text(c.min) }}</td>
                  <td class="max-w-40 truncate py-1 pr-3 font-mono text-xs" :title="text(c.max)">{{ text(c.max) }}</td>
                  <td class="py-1 pr-3">
                    <div
                      v-for="(entry, j) in c.top.slice(0, 3)"
                      :key="j"
                      class="flex max-w-56 gap-2 font-mono text-xs"
                      :title="text(entry.value)"
                    >
                      <span class="truncate">{{ entry.value === null ? 'NULL' : text(entry.value) }}</span>
                      <span class="shrink-0 text-muted">{{ percent(entry.fraction) }}</span>
                    </div>
                  </td>
                  <td class="py-1" :data-tour="i === 0 ? 'stats-source' : undefined">
                    <ColumnStatsSource :source="c.source" />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </div>
    </template>
  </UModal>
</template>
