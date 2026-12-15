<!-- Profile of a result column: distinct values, NULL share, min/max, most frequent values and a histogram of the
     loaded rows, the column's statistics in its table when the result reads one table, and where the dialect can
     summarize (DuckDB) the statistics of the whole result -->
<script setup lang="ts">
import type { CellValue, ColumnStats, QueryResult, ResultSet, TableStats } from '#core'
import { isSelectStatement } from '~~/core/sql/split.ts'
import { cellText } from '~~/core/values/model.ts'
import type { QueryTab } from '~/composables/tabs'
import { profileColumn } from '~/utils/column-profile'

const open = defineModel<boolean>('open', { default: false })
const props = defineProps<{ set: ResultSet; column: number; source?: QueryTab['source'] }>()

const { t, locale } = useI18n()
const { driverOf } = useConnections()
const { loadSchemas, loadTables, defaultSchema, state } = useSchema()

const name = computed(() => props.set.columns[props.column]!.name)
const profile = computed(() => profileColumn(props.set.rows.map((row) => row[props.column] ?? null)))
const number = (n: number) => n.toLocaleString(locale.value)
const percent = (n: number, of: number) =>
  of ? `${((n / of) * 100).toLocaleString(locale.value, { maximumFractionDigits: 1 })} %` : '–'
const text = (v: CellValue) => (v === null ? 'NULL' : cellText(v))
const edge = (n: number) => (profile.value.temporal ? new Date(n).toISOString() : number(n))
const peak = computed(() => Math.max(1, ...(profile.value.histogram ?? []).map((b) => b.count)))

// Statistics of the column in its table (catalog or a small sample, never the whole table), when the result reads a
// single table or materialized view.
const tableStats = ref<{ table: string; sample: TableStats['sample']; column: ColumnStats }>()
const tableStatsError = ref<string>()
// The statistics run on the connection's metadata session, one call after the other: closing the profile abandons
// its request, which the server then skips unless it has started, so it does not hold up the schema tree.
let statsRequest: string | undefined
function abandonStats() {
  if (statsRequest) api(`/api/stats/${statsRequest}/cancel`, { method: 'POST' }).catch(() => {})
  statsRequest = undefined
}
onBeforeUnmount(abandonStats)
watch(
  open,
  async (v) => {
    if (!v) return abandonStats()
    const { source, set } = props
    const driver = driverOf(source?.connectionId)
    if (!v || !source || !set.statement || !driver) return
    const ref = singleTableSource(source.sql.slice(set.statement.from, set.statement.to), sqlDialect(driver.dialect))
    if (!ref) return
    const target = { connectionId: source.connectionId, database: source.database }
    let request: string | undefined
    try {
      if (!state(target).schemas) await loadSchemas(target)
      const schema = ref.schema ?? defaultSchema(target)
      if (!schema) return
      if (!state(target).tables[schema]) await loadTables(target, schema)
      const tables = state(target).tables[schema] ?? []
      const table =
        tables.find((x) => x.name === ref.name) ?? tables.find((x) => x.name.toLowerCase() === ref.name.toLowerCase())
      if (!table || table.kind === 'view' || !open.value) return
      request = statsRequest = crypto.randomUUID()
      const stats = await api<TableStats>(`/api/connections/${source.connectionId}/stats`, {
        method: 'POST',
        body: { schema, table: table.name, database: source.database, request },
      })
      if (statsRequest !== request) return
      const column =
        stats.columns.find((c) => c.name === name.value) ??
        stats.columns.find((c) => c.name.toLowerCase() === name.value.toLowerCase())
      if (column) tableStats.value = { table: table.name, sample: stats.sample, column }
    } catch (e) {
      if (!request || statsRequest === request) tableStatsError.value = errorMessage(e)
    } finally {
      if (request && statsRequest === request) statsRequest = undefined
    }
  },
  { immediate: true },
)
const share = (n: number | null) =>
  n === null ? '–' : `${(n * 100).toLocaleString(locale.value, { maximumFractionDigits: 1 })} %`

// Statistics of the whole result: the statement runs again under the dialect's SUMMARIZE, in a session of its own.
const summary = ref<{ name: string; value: CellValue }[]>()
const summaryError = ref<string>()
const summarizing = ref(false)
const statement = computed(() => {
  const { source, set } = props
  const driver = driverOf(source?.connectionId)
  if (!source || !set.statement || !driver) return
  const split = sqlDialect(driver.dialect)
  const sql = source.sql.slice(set.statement.from, set.statement.to)
  const summarize = sqlDialects[split].summarize
  return summarize && isSelectStatement(sql, split) ? summarize(sql) : undefined
})

// Closing the profile closes the session of a running SUMMARIZE, which cancels it.
let summaryTab: string | undefined
onBeforeUnmount(() => summaryTab && api(`/api/tabs/${summaryTab}`, { method: 'DELETE' }).catch(() => {}))
watch(
  open,
  async (v) => {
    const sql = statement.value
    if (!v || !sql) return
    summarizing.value = true
    const id = (summaryTab = crypto.randomUUID())
    try {
      const { connectionId, database, params } = props.source!
      const result = await api<QueryResult>(`/api/tabs/${id}/execute`, {
        method: 'POST',
        timeout: false,
        body: { connectionId, database, sql, params, rowLimit: 10_000 },
      })
      const set = result.resultSets[0]!
      const names = set.columns.map((c) => c.name)
      const row = set.rows.find((r) => r[names.indexOf('column_name')] === name.value)
      summary.value = row?.flatMap((value, i) =>
        ['column_name', 'column_type'].includes(names[i]!) ? [] : [{ name: names[i]!, value }],
      )
    } catch (e) {
      summaryError.value = errorMessage(e)
    } finally {
      summarizing.value = false
      if (summaryTab === id) summaryTab = undefined
      api(`/api/tabs/${id}`, { method: 'DELETE' }).catch(() => {})
    }
  },
  { immediate: true },
)
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('profile.title', { name })"
    :description="
      set.truncated
        ? t('profile.loadedRows', { n: number(profile.rows) })
        : t('profile.allRows', { n: number(profile.rows) })
    "
    :ui="{ content: 'max-w-2xl' }"
  >
    <template #body>
      <div class="space-y-4 text-sm">
        <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
          <dt class="text-muted">{{ t('profile.distinct') }}</dt>
          <dd>{{ number(profile.distinct) }}</dd>
          <dt class="text-muted">NULL</dt>
          <dd>{{ number(profile.nulls) }} ({{ percent(profile.nulls, profile.rows) }})</dd>
          <dt class="text-muted">{{ t('profile.min') }}</dt>
          <dd class="truncate font-mono text-xs" :title="text(profile.min)">{{ text(profile.min) }}</dd>
          <dt class="text-muted">{{ t('profile.max') }}</dt>
          <dd class="truncate font-mono text-xs" :title="text(profile.max)">{{ text(profile.max) }}</dd>
        </dl>

        <section v-if="profile.top.length">
          <h3 class="mb-1 font-semibold">{{ t('profile.top') }}</h3>
          <ul class="space-y-0.5">
            <li v-for="(entry, i) in profile.top" :key="i" class="flex items-center gap-2">
              <span class="w-48 shrink-0 truncate font-mono text-xs" :title="text(entry.value)">{{
                text(entry.value)
              }}</span>
              <span
                class="h-2 rounded bg-primary/60"
                :style="{ width: `${(entry.count / profile.top[0]!.count) * 50}%` }"
              />
              <span class="text-xs text-muted"
                >{{ number(entry.count) }} ({{ percent(entry.count, profile.rows) }})</span
              >
            </li>
          </ul>
        </section>

        <section v-if="profile.histogram">
          <h3 class="mb-1 font-semibold">{{ t('profile.histogram') }}</h3>
          <div class="flex h-24 items-end gap-px">
            <div
              v-for="(bin, i) in profile.histogram"
              :key="i"
              class="flex-1 rounded-t bg-primary/60"
              :style="{ height: `${(bin.count / peak) * 100}%` }"
              :title="`${edge(bin.from)} – ${edge(bin.to)}: ${number(bin.count)}`"
            />
          </div>
          <div class="flex justify-between font-mono text-xs text-muted">
            <span>{{ edge(profile.histogram[0]!.from) }}</span>
            <span>{{ edge(profile.histogram.at(-1)!.to) }}</span>
          </div>
        </section>

        <section v-if="tableStats || tableStatsError" data-tour="profile-table-stats">
          <h3 class="mb-1 flex items-center gap-2 font-semibold">
            {{ t('stats.inTable', { name: tableStats?.table ?? '' }) }}
            <ColumnStatsSource v-if="tableStats" :source="tableStats.column.source" />
          </h3>
          <p v-if="tableStatsError" class="text-error">{{ tableStatsError }}</p>
          <dl v-else-if="tableStats" class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
            <dt class="text-muted">{{ t('profile.distinct') }}</dt>
            <dd>{{ tableStats.column.distinct === null ? '–' : number(tableStats.column.distinct) }}</dd>
            <dt class="text-muted">NULL</dt>
            <dd>{{ share(tableStats.column.nullFraction) }}</dd>
            <dt class="text-muted">{{ t('profile.min') }}</dt>
            <dd class="truncate font-mono text-xs" :title="text(tableStats.column.min)">
              {{ text(tableStats.column.min) }}
            </dd>
            <dt class="text-muted">{{ t('profile.max') }}</dt>
            <dd class="truncate font-mono text-xs" :title="text(tableStats.column.max)">
              {{ text(tableStats.column.max) }}
            </dd>
            <template v-if="tableStats.column.top.length">
              <dt class="text-muted">{{ t('profile.top') }}</dt>
              <dd class="truncate font-mono text-xs">
                {{ tableStats.column.top.map((e) => `${text(e.value)} (${share(e.fraction)})`).join(', ') }}
              </dd>
            </template>
          </dl>
          <p v-if="tableStats?.sample && tableStats.column.source !== 'catalog'" class="mt-1 text-xs text-muted">
            {{ t(`stats.sample.${tableStats.sample.method}`, { n: number(tableStats.sample.rows) }) }}
          </p>
        </section>

        <section v-if="statement">
          <h3 class="mb-1 font-semibold">{{ t('profile.summary') }}</h3>
          <p v-if="summarizing" class="flex items-center gap-2 text-muted">
            <UIcon name="i-lucide-loader-circle" class="animate-spin" />{{ t('profile.summarizing') }}
          </p>
          <p v-else-if="summaryError" class="text-error">{{ summaryError }}</p>
          <dl v-else-if="summary" class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
            <template v-for="entry in summary" :key="entry.name">
              <dt class="font-mono text-xs text-muted">{{ entry.name }}</dt>
              <dd class="truncate font-mono text-xs" :title="text(entry.value)">{{ text(entry.value) }}</dd>
            </template>
          </dl>
        </section>
      </div>
    </template>
  </UModal>
</template>
