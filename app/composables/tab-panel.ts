// State of a query tab's panel that outlives its mount: shown result, grid views, search, export, confirmations, and
// releasing a large result in the background
import type { EditorState, StateEffect } from '@codemirror/state'
import type { EffectScope } from 'vue'
import type { CutCell, ResultSet } from '#core'
import type { GridEdit } from './grid-edits'
import type { GridView } from './grid-view'
import { runOf, type TabRun, tabScope } from './tab-run'
import type { QueryTab } from './tabs'
import type { GridSearch } from '~/utils/grid-search'
import { TRANSPOSE_LIMIT, transposeResult } from '~/utils/grid-transpose'

/** What the panel calls on its mounted SQL editor. */
export interface PanelEditor {
  runnableSql(): { sql: string; from: number }
  hasSelection(): boolean
  selectedSql(): string
  insert(text: string): void
  focus(): void
}

/** The SQL editor as it was unmounted, taken over by its next mount (SqlEditor.vue). */
export interface EditorSnapshot {
  /** Content, selection and undo history; the next mount reconfigures it with its extensions. */
  state: EditorState
  scroll: StateEffect<unknown>
  /** Position of the error mark, if the editor still showed it. */
  error?: number
  /** The error position of the tab's run when the editor was unmounted; another one is shown at the next mount. */
  errorAt?: number
}

// A large result of a tab in the background is dropped after a while to free memory; the query stays and can run again.
const RELEASE_AFTER_MS = 5 * 60_000
const RELEASE_ROWS = 50_000

const panels = new WeakMap<TabRun, ReturnType<typeof createPanel>>()

/**
 * The panel state of the tab, created on the first mount of its panel (QueryPanel), as the composables it uses need the
 * component's context; it lives in the tab's scope (tabScope) until the tab leaves the window.
 */
export function useTabPanel(tab: QueryTab) {
  const run = runOf(tab)
  let panel = panels.get(run)
  if (!panel) {
    panel = tabScope(tab).run(() => createPanel(tab, run))!
    panels.set(run, panel)
  }
  return panel
}

function createPanel(tab: QueryTab, run: TabRun) {
  const { connectionOf } = useConnections()
  const { shownTabIds } = useTabs()
  const { fullValue } = useExecution()
  const { t } = useI18n()

  const connection = computed(() => connectionOf(tab.connectionId))
  // Set while the panel is mounted.
  const editor = shallowRef<PanelEditor | null>(null)
  const editorSnapshot = shallowRef<EditorSnapshot>()
  const queryRun = useQueryRun(tab, editor, connection)

  const pinned = usePinnedResults(tab)
  const { currentSet, pinView, viewedPin, shown } = pinned
  const editability = useResultEditability(tab, currentSet, viewedPin)
  const { edit, sourceConnection, saveEdits } = editability

  // A plan with a format is shown as a tree, or as the text the database returned.
  const planText = ref(false)

  // Both grids of the comparison share the search panel; while it is closed, the grids neither highlight nor filter.
  const searchOpen = ref(false)
  const search = ref<GridSearch>({
    query: '',
    caseSensitive: false,
    wholeWord: false,
    regexp: false,
    onlyMatches: false,
  })
  // A new result starts without a query (not on loading more rows, which replaces the result too).
  watch(
    () => run.executedAt,
    () => (search.value.query = ''),
  )

  // The pinned result next to the current one.
  const comparing = computed(() => !!run.compare && !!pinView.value)
  // Wide results with few rows read better transposed: one row per column. Not editable, as edits address rows.
  const transposed = ref(false)
  const canTranspose = computed(() => !!shown.value && shown.value.rows.length <= TRANSPOSE_LIMIT)
  const flipped = computed(() => transposed.value && canTranspose.value && !comparing.value)
  const gridResult = computed(() => (flipped.value ? transposeResult(shown.value!, t('grid.column')) : shown.value))

  const gridEdit = computed((): GridEdit | undefined => {
    const e = edit.value
    if (!e || !('target' in e) || viewedPin.value || flipped.value || comparing.value) return undefined
    return {
      target: e.target,
      confirm: !!sourceConnection.value?.confirmWrites,
      connection: sourceConnection.value?.name ?? '',
      save: saveEdits,
    }
  })

  // The grid of the shown result (on the right in the comparison) and the one of the compared pin, each a new view
  // for another result, which starts without the sorting, filters and edits of the one before.
  const cellFullValue = (cell: CutCell) => fullValue(tab, cell)
  const gridSearch = () => (searchOpen.value ? search.value : undefined)
  const grid = shallowRef<GridView>()
  const pinGrid = shallowRef<GridView>()
  function follow(slot: typeof grid, source: () => unknown[], result: () => ResultSet | undefined, edits: boolean) {
    // Detached from whatever scope is active when the watcher fires; stopped with the tab's scope.
    let scope: EffectScope | undefined
    onScopeDispose(() => scope?.stop())
    watch(
      source,
      (now, before) => {
        if (before && now.every((value, i) => value === before[i])) return
        scope?.stop()
        scope = undefined
        slot.value = undefined
        const initial = result()
        if (!initial?.columns.length) return
        scope = effectScope(true)
        slot.value = scope.run(() =>
          useGridView(
            () => result() ?? initial,
            () => (edits ? gridEdit.value?.target : undefined),
            gridSearch,
            cellFullValue,
          ),
        )
      },
      // Before the components render (pre), so none shows the grid of the old result with the new one.
      { immediate: true },
    )
  }
  follow(
    grid,
    () => [viewedPin.value?.id ?? run.resultIndex, flipped.value, comparing.value, gridResult.value?.columns],
    () => gridResult.value,
    true,
  )
  follow(
    pinGrid,
    () => [comparing.value && pinView.value?.id, pinView.value?.set.columns],
    () => (comparing.value ? pinView.value?.set : undefined),
    false,
  )

  const resultExport = useResultExport(tab, shown, viewedPin, grid)

  // Not with pending grid edits, which would be lost.
  let releaseTimer: ReturnType<typeof setTimeout> | undefined
  watch(
    () => shownTabIds.value.includes(tab.id),
    (shown) => {
      clearTimeout(releaseTimer)
      if (!shown) releaseTimer = setTimeout(releaseResult, RELEASE_AFTER_MS)
    },
  )
  onScopeDispose(() => clearTimeout(releaseTimer))
  function releaseResult() {
    const rows = run.result?.resultSets.reduce((n, set) => n + set.rows.length, 0) ?? 0
    if (rows < RELEASE_ROWS || run.running || run.exporting || grid.value?.changeCount) return
    run.result = undefined
    run.viewPin = run.compare ? undefined : run.viewPin
    run.compare = false
    run.released = true
  }

  return {
    connection,
    editor,
    editorSnapshot,
    ...queryRun,
    ...pinned,
    ...editability,
    planText,
    searchOpen,
    search,
    comparing,
    transposed,
    canTranspose,
    flipped,
    gridResult,
    gridEdit,
    grid,
    pinGrid,
    ...resultExport,
  }
}
