<!-- A query tab: toolbar, SQL editor and results with status bar, export bar, plans and confirmations -->
<script setup lang="ts">
/* eslint-disable vue/no-mutating-props -- `tab` is the shared reactive object from useTabs(), edited in place on purpose. */
import { SplitterGroup, SplitterPanel, SplitterResizeHandle } from 'reka-ui'
import type { ResultSet } from '#core'
import type { PanelEditor } from '~/composables/tab-panel'
import type { QuerySource } from '~/composables/tab-run'
import type { QueryTab } from '~/composables/tabs'
import { TRANSPOSE_LIMIT } from '~/utils/grid-transpose'
import { MAX_LOADED_ROWS } from '~~/core/session/result-limits.ts'

const props = defineProps<{ tab: QueryTab }>()
const emit = defineEmits<{ newConnection: [] }>()

const { driverOf, dialectOf } = useConnections()
const { run: runSql, cancel, loadMore } = useExecution()
const run = runOf(props.tab)
const { defaultSchema, completionSchema } = useSchema()
const { names: lintNames, writes: lintWrites } = useLintSettings()
const { settings } = useSettings()
const { snippetsFor } = useSnippets()
const { t, locale } = useI18n()
const toast = useToast()

// Results, grids, search, export and confirmations outlive the panel (composables/tab-panel.ts).
const {
  connection,
  editor,
  editorSnapshot,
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
  currentSet,
  pinView,
  viewedPin,
  shown,
  canPin,
  resultItems,
  pinResult,
  closePin,
  selectResult,
  edit,
  planText,
  searchOpen,
  search,
  comparing,
  transposed,
  canTranspose,
  flipped,
  gridEdit,
  grid,
  pinGrid,
  exportFormat,
  exportCompression,
  exportScope,
  exportMask,
  maskedColumns,
  insertTable,
  insertBatch,
  insertTarget,
  scopeItems,
  download,
  copyItems,
} = useTabPanel(props.tab)
const setEditor = (instance: unknown) => (editor.value = instance as PanelEditor | null)

const driver = computed(() => driverOf(props.tab.connectionId))
const { schemaTarget, model, load } = useEditorSchema(props.tab, driver)

async function copyPlan() {
  await copyText(run.plan?.text ?? '')
  toast.add({ title: t('query.planCopied'), color: 'success', icon: 'i-lucide-check' })
}

const showSwitcher = computed(
  () =>
    !busy.value && !run.error && !run.plan && (resultItems.value.length > 1 || !!run.pinned?.length || canPin.value),
)

// Column profile of the shown result, from its column header menu.
const profiled = shallowRef<{ set: ResultSet; column: number; source?: QuerySource }>()
const profileColumn = (column: number) =>
  (profiled.value = { set: shown.value!, column, source: viewedPin.value?.source ?? run.source })
const profiledOpen = defineDialog(
  () => !!profiled.value,
  () => (profiled.value = undefined),
)

// The whole editor content. Focus goes back to the editor so that ⌘Z undoes the formatting
// (on the button, WebKit's native undo would act on the editor's DOM instead).
async function format() {
  try {
    const { formatScript } = await import('~/utils/sql-format')
    const { sql, skipped } = formatScript(props.tab.sql, dialectOf(props.tab.connectionId), settings.value.sqlFormat)
    props.tab.sql = sql
    editor.value?.focus()
    if (skipped) {
      toast.add({
        title: t('query.formatSkipped', skipped),
        description: t('query.formatSkippedHint'),
        color: 'warning',
        icon: 'i-lucide-triangle-alert',
      })
    }
  } catch (e) {
    toastError(t('query.formatFailed'), e)
  }
}

const exportText = computed(() => {
  const p = run.exportProgress
  if (!p) return ''
  const n = (value: number) => value.toLocaleString(locale.value)
  if (p.total) return t('query.exportedOf', { done: n(p.done), total: n(p.total) })
  if (p.unit === 'bytes') return t('query.exportedSize', { size: formatBytes(p.bytes, locale.value) })
  const rate = Math.round(p.done / Math.max(p.elapsedMs / 1000, 1))
  return t('query.exportedSoFar', { done: n(p.done), size: formatBytes(p.bytes, locale.value), rate: n(rate) })
})

const busy = computed(() => run.running || !!run.exporting)

// In a split view (app.vue) two panels are mounted: keys and the menu act on the active tab's, the focused pane.
const { activeTabId } = useTabs()
const active = computed(() => activeTabId.value === props.tab.id)
defineShortcuts({ meta_shift_f: { usingInput: true, handler: () => active.value && format() } })
// Application menu (desktop app); app.vue builds the menu and enables the items.
defineMenuHandlers(() => (active.value ? menuHandlers : {}))
const menuHandlers = {
  run: execute,
  explain: () => showPlan(),
  cancel: () => cancel(props.tab),
  format: format,
  'save-snippet': () => {
    const sql = editor.value?.selectedSql() ?? props.tab.sql
    if (sql.trim()) snippetDraft.value = { name: '', sql, current: dialectOf(props.tab.connectionId) }
  },
  commit: () => runSql(props.tab, 'COMMIT'),
  rollback: () => runSql(props.tab, 'ROLLBACK'),
  export: download,
  // Guided tours (runMenuAction): the profile of the first column of the shown result.
  'column-profile': () => shown.value?.columns.length && profileColumn(0),
}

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

// Search panel above the grid.
const searchPanel = useTemplateRef<{ focus(): void }>('searchPanel')
const resultArea = useTemplateRef('resultArea')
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

// More rows run the statement again, so only for a single read-only statement, in the session it ran in.
const canLoadMore = computed(() => {
  const set = currentSet.value
  const { source } = run
  return (
    !viewedPin.value &&
    !!set?.truncated &&
    !!set.statement &&
    !!source &&
    source.connectionId === props.tab.connectionId &&
    source.database === props.tab.database &&
    isReadOnlyStatement(source.sql.slice(set.statement.from, set.statement.to), dialectOf(props.tab.connectionId))
  )
})
// At MAX_LOADED_ROWS "Load more" gives way to a hint to export the full result, which the server streams.
const atRowCap = computed(() => (currentSet.value?.rows.length ?? 0) >= MAX_LOADED_ROWS)
async function loadMoreRows() {
  try {
    await loadMore(props.tab)
  } catch (e) {
    toastError(t('query.loadMoreFailed'), e)
  }
}

const status = computed(() => {
  const { plan } = run
  if (plan?.file) return `${t('query.plan')} · ${plan.file}`
  if (plan) return `${t('query.plan')} · ${formatDuration(plan.durationMs)} · ${formatClock(plan.executedAt)}`
  const pin = viewedPin.value
  const r = run.result
  if (!r && !pin) return run.released ? t('query.released') : ''
  const time = pin
    ? `${t('query.pinned')} · ${formatDuration(pin.durationMs)} · ${formatClock(pin.executedAt)}`
    : `${formatDuration(r!.durationMs)} · ${formatClock(run.executedAt ?? Date.now())}`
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
      :run="run"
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
          :ref="setEditor"
          v-model="tab.sql"
          v-model:snapshot="editorSnapshot"
          :dialect="dialectOf(tab.connectionId)"
          :schema="schemaTarget ? completionSchema(schemaTarget) : {}"
          :default-schema="schemaTarget ? defaultSchema(schemaTarget) : undefined"
          :schema-model="model"
          :load="load"
          :lint="{ names: lintNames, writes: lintWrites }"
          :error-at="run.errorAt"
          :snippets="snippetsFor(dialectOf(tab.connectionId))"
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
            <span v-if="run.running">{{ t('query.running') }}</span>
            <span v-else-if="run.exporting">{{ t('query.exporting') }}</span>
            <span v-else-if="run.error" class="text-error">{{ t('common.error') }}</span>
            <span v-else class="truncate" :title="status">{{ status || t('query.notRun') }}</span>
          </span>
          <TransferProgress v-if="run.exportProgress" :progress="run.exportProgress" :text="exportText" inline />
          <UButton
            v-if="canLoadMore && !atRowCap && !run.error && !run.plan"
            size="xs"
            variant="link"
            class="-my-1 shrink-0 px-0"
            :label="t('query.loadMore')"
            :title="t('query.loadMoreHint', { n: tab.rowLimit.toLocaleString(locale) })"
            :disabled="busy"
            @click="loadMoreRows"
          />
          <span
            v-else-if="canLoadMore && atRowCap && !run.error && !run.plan"
            class="shrink-0"
            :title="t('query.rowCapHint')"
          >
            {{ t('query.rowCap', { n: MAX_LOADED_ROWS.toLocaleString(locale) }) }}
          </span>
          <ResultSwitcher
            v-if="showSwitcher"
            :run="run"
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
            v-if="!run.error && shown?.columns.length"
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
            v-if="!run.error && !run.plan && !run.compare && shown?.columns.length"
            icon="i-lucide-arrow-down-up"
            size="xs"
            color="neutral"
            :variant="flipped ? 'soft' : 'ghost'"
            :title="canTranspose ? t('grid.transpose') : t('grid.transposeTooMany', { n: TRANSPOSE_LIMIT })"
            :aria-label="t('grid.transpose')"
            :aria-pressed="flipped"
            :disabled="!canTranspose"
            class="-my-1"
            @click="transposed = !transposed"
          />
          <UButton
            v-if="!busy && !run.error && run.plan?.format"
            :icon="planText ? 'i-lucide-list-tree' : 'i-lucide-file-text'"
            size="xs"
            color="neutral"
            variant="ghost"
            :label="planText ? t('plan.showTree') : t('plan.showText')"
            class="ml-auto"
            @click="planText = !planText"
          />
          <UButton
            v-if="!busy && !run.error && run.plan"
            icon="i-lucide-copy"
            data-tour="plan-copy"
            size="xs"
            color="neutral"
            variant="ghost"
            :label="t('common.copy')"
            :class="!run.plan.format && 'ml-auto'"
            @click="copyPlan"
          />
        </div>
        <GridSearchPanel
          v-if="searchOpen && !run.error && shown?.columns.length"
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
            v-if="run.error"
            role="alert"
            color="error"
            variant="subtle"
            icon="i-lucide-circle-alert"
            :description="run.error"
            class="m-3 w-auto whitespace-pre-wrap font-mono"
          />
          <LazyPlanView v-else-if="run.plan?.format && !planText" :plan="run.plan.text" :format="run.plan.format" />
          <pre v-else-if="run.plan" class="h-full overflow-auto p-3 font-mono text-xs">{{ run.plan.text }}</pre>
          <!-- Both grids share the search; its hit count and the row count in the status are the current result's. -->
          <SplitterGroup v-else-if="comparing" direction="horizontal" class="h-full">
            <SplitterPanel :min-size="10" class="overflow-hidden">
              <LazyResultGrid
                v-if="pinGrid"
                :key="pinGrid.id"
                :view="pinGrid"
                :insert-target="insertTarget"
                :mask-connection-id="pinView?.source?.connectionId"
              />
            </SplitterPanel>
            <SplitterResizeHandle
              class="w-px bg-(--ui-border) data-[state=drag]:bg-primary data-[state=hover]:bg-primary"
            />
            <SplitterPanel :min-size="10" class="overflow-hidden">
              <LazyResultGrid
                v-if="grid"
                :key="grid.id"
                :view="grid"
                :insert-target="insertTarget"
                :mask-connection-id="run.source?.connectionId"
              />
            </SplitterPanel>
          </SplitterGroup>
          <LazyResultGrid
            v-else-if="grid"
            :key="grid.id"
            :view="grid"
            :profile="flipped ? undefined : profileColumn"
            :edit="gridEdit"
            :insert-target="insertTarget"
            :mask-connection-id="flipped ? undefined : (viewedPin?.source ?? run.source)?.connectionId"
          />
          <!-- Statements without a result set (DML, DDL): the status bar has the affected rows. -->
          <div
            v-else-if="!busy && run.result"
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
            @select="
              (e) => {
                tab.sql = e.sql
                tab.connectionId ??= e.connectionId
              }
            "
          />
        </div>
        <ResultExportBar
          v-if="!run.error && shown?.columns.length"
          v-model:format="exportFormat"
          v-model:compression="exportCompression"
          v-model:scope="exportScope"
          v-model:table="insertTable"
          v-model:batch="insertBatch"
          v-model:mask="exportMask"
          :masked-columns="maskedColumns"
          :run="run"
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
      :running="run.running"
      :dry-run="pendingDryRun"
      :can-dry-run="canDryRun && !!pending && isDml(pending.sql)"
      :dry-run-title="dryRunTitle"
      @confirm-unfiltered="confirmUnfiltered"
      @confirm-run="confirmRun"
      @dry-run="dryRunPending"
      @run-warned="runWarned"
      @show-plan="showWarnedPlan"
    />
    <LazyGridColumnProfile v-if="profiled" v-model:open="profiledOpen" v-bind="profiled" />
  </div>
</template>
