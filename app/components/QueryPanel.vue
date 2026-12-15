<!-- A query tab: toolbar, SQL editor and results with status bar, export bar, plans and confirmations -->
<script setup lang="ts">
/* eslint-disable vue/no-mutating-props -- `tab` is the shared reactive object from useTabs(), edited in place on purpose. */
import { SplitterGroup, SplitterPanel, SplitterResizeHandle } from 'reka-ui'
import type { CellValue, CutCell, ResultColumn, ResultSet } from '#core'
import type { QueryTab } from '~/composables/tabs'
import type { GridSearch } from '~/utils/grid-search'
import { TRANSPOSE_LIMIT, transposeResult } from '~/utils/grid-transpose'
import { MAX_LOADED_ROWS } from '~~/core/session/result-limits.ts'

const props = defineProps<{ tab: QueryTab }>()
const emit = defineEmits<{ newConnection: []; importConnections: [] }>()

const { driverOf, connectionOf } = useConnections()
const { activeTabId } = useTabs()
const { run, cancel, loadMore, fullValue } = useExecution()
const cellFullValue = (cell: CutCell) => fullValue(props.tab, cell)
const { defaultSchema, completionSchema } = useSchema()
const { names: lintNames, writes: lintWrites } = useLintSettings()
const { settings } = useSettings()
const { t, locale } = useI18n()
const toast = useToast()

const editor = useTemplateRef('editor')
const driver = computed(() => driverOf(props.tab.connectionId))
const connection = computed(() => connectionOf(props.tab.connectionId))
const { schemaTarget, model, load } = useEditorSchema(props.tab, driver)

const {
  pending,
  pendingUnfiltered,
  planWarning,
  pendingDryRun,
  checking,
  canDryRun,
  execute,
  showPlan,
  runWarned,
  showWarnedPlan,
  confirmRun,
  confirmUnfiltered,
  isDml,
  dryRunTitle,
  dryRunEditor,
  dryRunPending,
} = useQueryRun(props.tab, editor, connection)

// A plan with a format is shown as a tree, or as the text the database returned.
const planText = ref(false)

async function copyPlan() {
  await navigator.clipboard.writeText(props.tab.plan?.text ?? '')
  toast.add({ title: t('query.planCopied'), color: 'success', icon: 'i-lucide-check' })
}

const { currentSet, pinView, viewedPin, shown, canPin, resultItems, pinResult, closePin, selectResult } =
  usePinnedResults(props.tab)
const showSwitcher = computed(
  () =>
    !busy.value &&
    !props.tab.error &&
    !props.tab.plan &&
    (resultItems.value.length > 1 || !!props.tab.pinned?.length || canPin.value),
)

const { edit, sourceConnection, saveEdits } = useResultEditability(props.tab, currentSet, viewedPin)

// Wide results with few rows read better transposed: one row per column. Not editable, as edits address rows.
const transposed = ref(false)
const canTranspose = computed(() => !!shown.value && shown.value.rows.length <= TRANSPOSE_LIMIT)
const gridResult = computed(() =>
  transposed.value && canTranspose.value ? transposeResult(shown.value!, t('grid.column')) : shown.value,
)

// Column profile of the shown result, from its column header menu.
const profiled = shallowRef<{ set: ResultSet; column: number; source?: QueryTab['source'] }>()
const profileColumn = (column: number) =>
  (profiled.value = { set: shown.value!, column, source: viewedPin.value?.source ?? props.tab.source })

const grid = useTemplateRef<{
  filteredCount?: number
  selectionSummary?: string
  hitCount: number
  hitsCapped: boolean
  changeCount: number
  cutCount: number
  current: number
  step(dir: 1 | -1): void
  view(): { columns: ResultColumn[]; rows: CellValue[][] }
}>('grid')
const {
  exportFormat,
  exportScope,
  exportMask,
  maskedColumns,
  insertTable,
  insertBatch,
  insertTarget,
  scopeItems,
  download,
  copyItems,
} = useResultExport(props.tab, shown, viewedPin, grid)

// The whole editor content. Focus goes back to the editor so that ⌘Z undoes the formatting
// (on the button, WebKit's native undo would act on the editor's DOM instead).
async function format() {
  try {
    const { formatSql } = await import('~/utils/sql-format')
    props.tab.sql = formatSql(props.tab.sql, sqlDialect(driver.value?.dialect ?? 'postgres'), settings.value.sqlFormat)
    editor.value?.focus()
  } catch (e) {
    toast.add({
      title: t('query.formatFailed'),
      description: errorMessage(e),
      color: 'error',
      icon: 'i-lucide-circle-alert',
    })
  }
}

const busy = computed(() => props.tab.running || !!props.tab.exporting)

// Every open tab keeps its panel mounted, so the shortcuts only apply to the visible one.
const active = computed(() => props.tab.id === activeTabId.value)
defineShortcuts(computed(() => (active.value ? { meta_shift_f: { usingInput: true, handler: format } } : {})))
// Application menu (desktop app); app.vue builds the menu and enables the items.
defineMenuHandlers(() =>
  active.value
    ? {
        run: execute,
        explain: () => showPlan(),
        cancel: () => cancel(props.tab),
        format: format,
        commit: () => run(props.tab, 'COMMIT'),
        rollback: () => run(props.tab, 'ROLLBACK'),
        export: download,
        // Guided tours (runMenuAction): the profile of the first column of the shown result.
        'column-profile': () => shown.value?.columns.length && profileColumn(0),
        // Guided tours (runMenuAction): closes the dialogs a run opened.
        'close-dialogs': () => {
          profiled.value = undefined
          pending.value = undefined
          pendingUnfiltered.value = undefined
          planWarning.value = undefined
        },
      }
    : {},
)

// Ctrl+C cancels like in a terminal. On macOS the key has no other use; elsewhere it is copy, so it
// only cancels when nothing is selected that it would copy.
const { macOS } = useKbd()
function onKeydown(e: KeyboardEvent) {
  if (!active.value || !busy.value || !driver.value?.capabilities.supportsCancel) return
  if (!e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'c') return
  if (!macOS.value && (editor.value?.hasSelection() || !window.getSelection()?.isCollapsed)) return
  e.preventDefault()
  cancel(props.tab)
}
onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))

// Search panel above the grid. While it is closed, the grid neither highlights nor filters.
const searchPanel = useTemplateRef<{ focus(): void }>('searchPanel')
const resultArea = useTemplateRef('resultArea')
const searchOpen = ref(false)
const search = ref<GridSearch>({ query: '', caseSensitive: false, wholeWord: false, regexp: false, onlyMatches: false })
async function openSearch() {
  searchOpen.value = true
  await nextTick()
  searchPanel.value?.focus()
}
function closeSearch() {
  searchOpen.value = false
  resultArea.value?.focus()
}

// ⌘F with focus in the result area or the search panel opens the panel. The editor has its own search, so the
// shortcut is not global.
function onResultKeydown(e: KeyboardEvent) {
  if (e.key.toLowerCase() !== 'f' || !(macOS.value ? e.metaKey : e.ctrlKey) || e.shiftKey || e.altKey) return
  if (!grid.value) return
  e.preventDefault()
  openSearch()
}
// A new result starts without a query (not on loading more rows, which replaces the result too).
watch(
  () => props.tab.executedAt,
  () => (search.value.query = ''),
)

// More rows run the statement again, so only for a single read-only statement, in the session it ran in.
const canLoadMore = computed(() => {
  const set = currentSet.value
  const { source } = props.tab
  return (
    !viewedPin.value &&
    !!set?.truncated &&
    !!set.statement &&
    !!source &&
    source.connectionId === props.tab.connectionId &&
    source.database === props.tab.database &&
    isReadOnlyStatement(
      source.sql.slice(set.statement.from, set.statement.to),
      sqlDialect(driver.value?.dialect ?? 'postgres'),
    )
  )
})
// At MAX_LOADED_ROWS "Load more" gives way to a hint to export the full result, which the server streams.
const atRowCap = computed(() => (currentSet.value?.rows.length ?? 0) >= MAX_LOADED_ROWS)
async function loadMoreRows() {
  try {
    await loadMore(props.tab)
  } catch (e) {
    toast.add({
      title: t('query.loadMoreFailed'),
      description: errorMessage(e),
      color: 'error',
      icon: 'i-lucide-circle-alert',
    })
  }
}

// A large result of a tab in the background is dropped after a while to free memory; the query stays and can run again.
// Not with pending grid edits, which would be lost.
const RELEASE_AFTER_MS = 5 * 60_000
const RELEASE_ROWS = 50_000
let releaseTimer: ReturnType<typeof setTimeout> | undefined
watch(
  () => activeTabId.value === props.tab.id,
  (active) => {
    clearTimeout(releaseTimer)
    if (!active) releaseTimer = setTimeout(releaseResult, RELEASE_AFTER_MS)
  },
)
onBeforeUnmount(() => clearTimeout(releaseTimer))
function releaseResult() {
  const { tab } = props
  const rows = tab.result?.resultSets.reduce((n, set) => n + set.rows.length, 0) ?? 0
  if (rows < RELEASE_ROWS || tab.running || tab.exporting || grid.value?.changeCount) return
  tab.result = undefined
  tab.viewPin = tab.compare ? undefined : tab.viewPin
  tab.compare = false
  tab.released = true
}

const status = computed(() => {
  const { plan } = props.tab
  if (plan?.file) return `${t('query.plan')} · ${plan.file}`
  if (plan) return `${t('query.plan')} · ${formatDuration(plan.durationMs)} · ${formatClock(plan.executedAt)}`
  const pin = viewedPin.value
  const r = props.tab.result
  if (!r && !pin) return props.tab.released ? t('query.released') : ''
  const time = pin
    ? `${t('query.pinned')} · ${formatDuration(pin.durationMs)} · ${formatClock(pin.executedAt)}`
    : `${formatDuration(r!.durationMs)} · ${formatClock(props.tab.executedAt ?? Date.now())}`
  const set = shown.value
  if (!set) {
    return `${t(
      'common.rowsAffected',
      { n: (r?.affectedRows ?? 0).toLocaleString(locale.value) },
      r?.affectedRows ?? 0,
    )} · ${time}`
  }
  const filtered = grid.value?.filteredCount
  const n = (value: number) => value.toLocaleString(locale.value)
  const rows =
    filtered === undefined
      ? n(set.rows.length)
      : t('query.filteredOf', { filtered: n(filtered), rows: n(set.rows.length) })
  return `${t('common.rows', { n: rows }, set.rows.length)}${
    set.truncated ? ` – ${t('query.truncated', { limit: n(set.rows.length) })}` : ''
  }${grid.value?.selectionSummary ? ` · ${grid.value.selectionSummary}` : ''} · ${time}`
})
</script>

<template>
  <!-- Container queries: the panel width depends on the sidebar, not only on the viewport. -->
  <div class="@container flex h-full flex-col">
    <QueryToolbar
      :tab="tab"
      :connection="connection"
      :driver="driver"
      :checking="checking"
      :busy="busy"
      :can-dry-run="canDryRun"
      @execute="execute"
      @explain="showPlan"
      @dry-run="dryRunEditor"
      @format="format"
    />

    <SplitterGroup direction="vertical" auto-save-id="colwerk-query-panel" class="min-h-0 flex-1">
      <SplitterPanel :default-size="40" :min-size="10" class="overflow-hidden" data-tour="editor">
        <LazySqlEditor
          ref="editor"
          v-model="tab.sql"
          :dialect="driver?.dialect"
          :schema="schemaTarget ? completionSchema(schemaTarget) : {}"
          :default-schema="schemaTarget ? defaultSchema(schemaTarget) : undefined"
          :schema-model="model"
          :load="load"
          :lint="{ names: lintNames, writes: lintWrites }"
          :error-at="tab.errorAt"
          @run="execute"
          @explain="showPlan()"
        />
      </SplitterPanel>
      <SplitterResizeHandle class="h-px bg-(--ui-border) data-[state=drag]:bg-primary data-[state=hover]:bg-primary" />

      <SplitterPanel :min-size="15" class="flex flex-col" data-tour="results">
        <div class="flex items-center gap-2 border-b border-default px-3 py-1.5 text-xs text-muted">
          <!-- Announced by screen readers, so running a query (⌘Enter) gets feedback without looking. -->
          <span role="status" class="flex min-w-0 items-center gap-2">
            <UIcon v-if="busy" name="i-lucide-loader-circle" class="animate-spin" />
            <span v-if="tab.running">{{ t('query.running') }}</span>
            <span v-else-if="tab.exporting">{{ t('query.exporting') }}</span>
            <span v-else-if="tab.error" class="text-error">{{ t('common.error') }}</span>
            <span v-else class="truncate" :title="status">{{ status || t('query.notRun') }}</span>
          </span>
          <UButton
            v-if="canLoadMore && !atRowCap && !tab.error && !tab.plan"
            size="xs"
            variant="link"
            class="-my-1 shrink-0 px-0"
            :label="t('query.loadMore')"
            :title="t('query.loadMoreHint', { n: tab.rowLimit.toLocaleString(locale) })"
            :disabled="busy"
            @click="loadMoreRows"
          />
          <span
            v-else-if="canLoadMore && atRowCap && !tab.error && !tab.plan"
            class="shrink-0"
            :title="t('query.rowCapHint')"
          >
            {{ t('query.rowCap', { n: MAX_LOADED_ROWS.toLocaleString(locale) }) }}
          </span>
          <ResultSwitcher
            v-if="showSwitcher"
            :tab="tab"
            :items="resultItems"
            :viewed-pin="viewedPin"
            :pin-view="pinView"
            :can-pin="canPin"
            :can-compare="!!currentSet?.columns.length"
            @select="selectResult"
            @pin="pinResult"
            @close="closePin"
          />
          <!-- Pushed to the right edge itself only without result buttons: two auto margins would split the space. -->
          <UButton
            v-if="!tab.error && shown?.columns.length"
            icon="i-lucide-search"
            data-tour="search"
            size="xs"
            color="neutral"
            :variant="searchOpen ? 'soft' : 'ghost'"
            :title="t('gridSearch.open')"
            :aria-label="t('gridSearch.open')"
            :aria-pressed="searchOpen"
            class="-my-1"
            :class="showSwitcher ? '' : 'ml-auto'"
            @click="searchOpen ? closeSearch() : openSearch()"
          />
          <UButton
            v-if="!tab.error && !tab.plan && !tab.compare && shown?.columns.length"
            icon="i-lucide-arrow-down-up"
            size="xs"
            color="neutral"
            :variant="transposed && canTranspose ? 'soft' : 'ghost'"
            :title="canTranspose ? t('grid.transpose') : t('grid.transposeTooMany', { n: TRANSPOSE_LIMIT })"
            :aria-label="t('grid.transpose')"
            :aria-pressed="transposed && canTranspose"
            :disabled="!canTranspose"
            class="-my-1"
            @click="transposed = !transposed"
          />
          <UButton
            v-if="!busy && !tab.error && tab.plan?.format"
            :icon="planText ? 'i-lucide-list-tree' : 'i-lucide-file-text'"
            size="xs"
            color="neutral"
            variant="ghost"
            :label="planText ? t('plan.showTree') : t('plan.showText')"
            class="ml-auto"
            @click="planText = !planText"
          />
          <UButton
            v-if="!busy && !tab.error && tab.plan"
            icon="i-lucide-copy"
            data-tour="plan-copy"
            size="xs"
            color="neutral"
            variant="ghost"
            :label="t('common.copy')"
            :class="!tab.plan.format && 'ml-auto'"
            @click="copyPlan"
          />
        </div>
        <GridSearchPanel
          v-if="searchOpen && !tab.error && shown?.columns.length"
          ref="searchPanel"
          v-model="search"
          :count="grid?.hitCount ?? 0"
          :capped="grid?.hitsCapped"
          :current="grid?.current ?? -1"
          @step="grid?.step($event)"
          @close="closeSearch"
          @keydown="onResultKeydown"
        />
        <!-- Focusable so that a click into the grid moves the focus here and ⌘F reaches the handler. -->
        <div
          ref="resultArea"
          class="min-h-0 flex-1 overflow-hidden outline-none"
          tabindex="-1"
          @keydown="onResultKeydown"
        >
          <UAlert
            v-if="tab.error"
            role="alert"
            color="error"
            variant="subtle"
            icon="i-lucide-circle-alert"
            :description="tab.error"
            class="m-3 w-auto whitespace-pre-wrap font-mono"
          />
          <LazyPlanView v-else-if="tab.plan?.format && !planText" :plan="tab.plan.text" :format="tab.plan.format" />
          <pre v-else-if="tab.plan" class="h-full overflow-auto p-3 font-mono text-xs">{{ tab.plan.text }}</pre>
          <!-- Both grids share the search; its hit count and the row count in the status are the current result's. -->
          <SplitterGroup v-else-if="tab.compare && pinView" direction="horizontal" class="h-full">
            <SplitterPanel :min-size="10" class="overflow-hidden">
              <LazyResultGrid
                :key="pinView.id"
                :search="searchOpen ? search : undefined"
                :result="pinView.set"
                :full-value="cellFullValue"
                :insert-target="insertTarget"
                :mask-connection-id="pinView.source?.connectionId"
              />
            </SplitterPanel>
            <SplitterResizeHandle
              class="w-px bg-(--ui-border) data-[state=drag]:bg-primary data-[state=hover]:bg-primary"
            />
            <SplitterPanel :min-size="10" class="overflow-hidden">
              <LazyResultGrid
                v-if="currentSet?.columns.length"
                ref="grid"
                :key="tab.resultIndex"
                :search="searchOpen ? search : undefined"
                :result="currentSet"
                :full-value="cellFullValue"
                :insert-target="insertTarget"
                :mask-connection-id="tab.source?.connectionId"
              />
            </SplitterPanel>
          </SplitterGroup>
          <LazyResultGrid
            v-else-if="shown?.columns.length"
            ref="grid"
            :key="`${viewedPin?.id ?? tab.resultIndex}${transposed && canTranspose ? '-t' : ''}`"
            :search="searchOpen ? search : undefined"
            :result="gridResult!"
            :full-value="cellFullValue"
            :profile="transposed && canTranspose ? undefined : profileColumn"
            :edit="
              edit && 'target' in edit && !viewedPin && !(transposed && canTranspose)
                ? {
                    target: edit.target,
                    confirm: !!sourceConnection?.confirmWrites,
                    connection: sourceConnection?.name ?? '',
                    save: saveEdits,
                  }
                : undefined
            "
            :insert-target="insertTarget"
            :mask-connection-id="
              transposed && canTranspose ? undefined : (viewedPin?.source ?? tab.source)?.connectionId
            "
          />
          <!-- Statements without a result set (DML, DDL): the status bar has the affected rows. -->
          <div
            v-else-if="!busy && tab.result"
            class="flex h-full flex-col items-center justify-center gap-2 p-3 text-sm text-muted"
          >
            <UIcon name="i-lucide-circle-check" class="size-6" />
            <span>{{ t('query.noResultSet') }}</span>
          </div>
          <EmptyState
            v-else-if="!busy && !tab.sql.trim()"
            :connection-id="tab.connectionId"
            :database="tab.database"
            @new-connection="emit('newConnection')"
            @import-connections="emit('importConnections')"
            @select="
              (e) => {
                tab.sql = e.sql
                tab.connectionId ??= e.connectionId
              }
            "
          />
        </div>
        <ResultExportBar
          v-if="!tab.error && shown?.columns.length"
          v-model:format="exportFormat"
          v-model:scope="exportScope"
          v-model:table="insertTable"
          v-model:batch="insertBatch"
          v-model:mask="exportMask"
          :masked-columns="maskedColumns"
          :tab="tab"
          :truncated="shown.truncated"
          :scope-items="scopeItems"
          :copy-items="copyItems"
          :read-only="edit && 'block' in edit ? edit : undefined"
          @download="download"
        />
      </SplitterPanel>
    </SplitterGroup>

    <QueryRunModals
      v-model:unfiltered="pendingUnfiltered"
      v-model:pending="pending"
      v-model:plan-warning="planWarning"
      :connection="connection?.name"
      :mcp="tab.mcp"
      :running="tab.running"
      :dry-run="pendingDryRun"
      :can-dry-run="canDryRun && !!pending && isDml(pending.sql)"
      :dry-run-title="dryRunTitle"
      @confirm-unfiltered="confirmUnfiltered"
      @confirm-run="confirmRun"
      @dry-run="dryRunPending"
      @run-warned="runWarned"
      @show-plan="showWarnedPlan"
    />
    <VariablesModal :tab-id="tab.id" />
    <LazyGridColumnProfile
      v-if="profiled"
      :open="!!profiled"
      v-bind="profiled"
      @update:open="(v: boolean) => !v && (profiled = undefined)"
    />
  </div>
</template>
