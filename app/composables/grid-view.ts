// State of one result grid, kept by its tab while the grid is not mounted: sorting, filters, pinned, hidden and sized
// columns, pending edits, selection, search hits and the scroll position; ResultGrid renders it
import type { TableRow } from '@nuxt/ui'
import type { CellValue, CutCell, ResultColumn, ResultSet } from '#core'
import { cellText } from '~~/core/values/model.ts'
import type { DisplayOptions } from '~~/core/data/settings.ts'
import type { GridColumn as Column, GridRow as Row } from '~/utils/grid-cells'
import { type GridSearch, searchMatcher } from '~/utils/grid-search'
import type { EditTarget } from '~/utils/table-edit'

/** The mounted UTable of a ResultGrid. */
export interface GridTable {
  $el: HTMLElement
  tableApi: {
    getTotalSize(): number
    getVisibleLeafColumns(): { id: string }[]
    getRowModel(): { rows: TableRow<Row>[] }
    getFilteredRowModel(): { rows: unknown[] }
  }
}

/** A cell by its position in the shown rows and in `getVisibleCells()` (0 is `#`). */
export type CellAt = { row: number; col: number }

/** Height of a grid row in pixels by the row density of the settings, for the virtualized table. */
export const gridRowHeight = (density: DisplayOptions['density']) => (density === 'compact' ? 25 : 29)
// Search hits are counted up to this many.
const MAX_HITS = 10_000

let views = 0

/**
 * `result`: the result set the grid shows; its columns stay the same for the view's lifetime (its owner starts a new
 * view for other columns), loading more rows keeps them. `target`: where edits are written, when the result can be
 * edited. `search`: the search of the tab's search panel, undefined while it is closed. `fullValue`: fetches the full
 * value of a cell the server cut (`result.cut`, core/session/result-limits.ts).
 */
export function useGridView(
  result: () => ResultSet,
  target: () => EditTarget | undefined,
  search: () => GridSearch | undefined,
  fullValue?: (cell: CutCell) => Promise<CellValue>,
) {
  const { t, locale } = useI18n()

  // Cells the server cut, by row and column. Their full value is fetched where it is shown whole, copied or edited, so
  // a cut value is never written back.
  const cutCells = computed(() => {
    const byRow = new Map<number, Map<number, CutCell>>()
    for (const c of result().cut ?? []) {
      if (!byRow.has(c.row)) byRow.set(c.row, new Map())
      byRow.get(c.row)!.set(c.column, c)
    }
    return byRow
  })
  const cutCell = (index: number, col: number) => cutCells.value.get(index)?.get(col)
  // The full value of a cut cell, undefined if the cell is not cut; rejects (after a toast) if it cannot be fetched.
  function cutFullValue(index: number, col: number): Promise<CellValue> | undefined {
    const cut = cutCell(index, col)
    if (!cut) return undefined
    if (!fullValue) return Promise.reject(new Error('no full value'))
    return fullValue(cut).catch((e) => {
      toastError(t('grid.fullValueFailed'), e)
      throw e
    })
  }
  const cutCount = computed(() => result().cut?.length ?? 0)

  // Pending edits (#60): nothing is written until "Save".
  const edits = useGridEdits(result, target, cutFullValue)
  const { changes, changeCount, currentValue } = edits

  const resultRows = computed<Row[]>(() => result().rows.map((cells, index) => ({ index, cells })))
  // New rows follow the result rows; DEFAULT is NULL for sorting.
  const data = computed<Row[]>(() =>
    changes.inserted.length
      ? [
          ...resultRows.value,
          ...changes.inserted.map((values, i) => ({
            index: result().rows.length + i,
            cells: values.map((v) => ('value' in v ? v.value : null)),
          })),
        ]
      : resultRows.value,
  )

  const sorting = ref<{ id: string; desc: boolean }[]>([])
  // The `#` column always stays at the left edge; columns pinned later are appended after it.
  const columnPinning = ref<{ left: string[]; right: string[] }>({ left: ['#'], right: [] })
  const columnVisibility = ref<Record<string, boolean>>({})
  const columnSizing = ref<Record<string, number>>({})
  const columnFilters = ref<{ id: string; value: unknown }[]>([])
  /** Where the grid was scrolled to when it was unmounted. */
  const scroll = { top: 0, left: 0 }

  // Set while the grid is mounted.
  const table = shallowRef<GridTable>()

  // Searching 100k rows on every keystroke would make typing lag.
  const applied = shallowRef(search() && { ...search()! })
  let searchTimer: ReturnType<typeof setTimeout> | undefined
  watch(
    () => search() && { ...search()! },
    (value) => {
      clearTimeout(searchTimer)
      searchTimer = setTimeout(() => (applied.value = value), 200)
    },
  )
  onScopeDispose(() => clearTimeout(searchTimer))
  const matcher = computed(() => applied.value && searchMatcher(applied.value))
  // "Only rows with hits" filters with the global filter. Its value is the search as text, so that every change of the
  // search makes it run again; the filter function uses `matcher`.
  const globalFilter = computed(() =>
    applied.value?.onlyMatches && typeof matcher.value === 'function' ? JSON.stringify(applied.value) : undefined,
  )

  // The filtered row model is memoized on the filter state, not on visibility: a new array makes the
  // search's row filter run again over the columns visible now.
  watch(columnVisibility, () => {
    if (globalFilter.value) columnFilters.value = [...columnFilters.value]
  })

  // The default only searches columns whose first value is a string or number. NULL (undefined here) matches nothing.
  const globalFilterOptions = {
    globalFilterFn: (row: TableRow<Row>, id: string) => {
      const value = row.getValue<CellValue | undefined>(id)
      return value !== undefined && typeof matcher.value === 'function' && matcher.value(cellText(value))
    },
    getColumnCanGlobalFilter: (column: Column) => column.getIsVisible(),
  }

  const filteredCount = computed(() =>
    globalFilter.value || columnFilters.value.length
      ? table.value?.tableApi.getFilteredRowModel().rows.length
      : undefined,
  )
  // Columns and rows as the grid shows them now: visible columns in their order, rows sorted and filtered.
  function shownView(): { columns: ResultColumn[]; rows: CellValue[][] } | undefined {
    const api = table.value?.tableApi
    if (!api) return undefined
    const indices = api
      .getVisibleLeafColumns()
      .filter((c) => c.id !== '#')
      .map((c) => Number(c.id))
    return {
      columns: indices.map((i) => result().columns[i]!),
      rows: api.getRowModel().rows.map((row) => indices.map((i) => row.original.cells[i] ?? null)),
    }
  }

  // Range selection, by dragging or shift+click.
  const anchor = shallowRef<CellAt>()
  const head = shallowRef<CellAt>()
  // Positions change meaning with the order, filter and columns.
  watch([result, sorting, columnFilters, globalFilter, columnVisibility, columnPinning], () => {
    anchor.value = head.value = undefined
  })
  const shownRows = () => table.value?.tableApi.getRowModel().rows ?? []
  // Result row and column indexes of the range, top to bottom and left to right.
  const range = computed(() => {
    const [a, b, rows] = [anchor.value, head.value, shownRows()]
    if (!a || !b || !rows.length) return undefined
    return {
      rows: rows.slice(Math.min(a.row, b.row), Math.max(a.row, b.row) + 1).map((r) => r.original.index),
      cols: rows[0]!
        .getVisibleCells()
        .slice(Math.min(a.col, b.col), Math.max(a.col, b.col) + 1)
        .map((c) => Number(c.column.id)),
    }
  })
  const selection = computed(() => range.value && { rows: new Set(range.value.rows), cols: new Set(range.value.cols) })
  // Values as the cells show them, pending edits included; DEFAULT counts as empty.
  const rangeValues = () =>
    range.value!.rows.map((index) =>
      range.value!.cols.map((col) => {
        const v = currentValue(index, col)
        return 'default' in v ? null : v.value
      }),
    )
  // Count, Sum and Average for the status line, from two cells on.
  const selectionSummary = computed(() => {
    if (!range.value || range.value.rows.length * range.value.cols.length < 2) return undefined
    const { count, sum, average } = rangeStats(rangeValues().flat())
    // A string keeps the exact decimal sum (Intl.NumberFormat formats numeric strings without rounding them to a float).
    const n = (v: number | string, digits = 20) =>
      new Intl.NumberFormat(locale.value, { maximumFractionDigits: digits }).format(v as number)
    return [
      t('grid.count', { n: n(count) }),
      ...(sum === undefined ? [] : [t('grid.sum', { n: n(sum) }), t('grid.average', { n: n(average!, 6) })]),
    ].join(' · ')
  })

  // Search hits in the order shown: rows top to bottom, each row's visible cells left to right, at most MAX_HITS. The
  // current hit becomes the selection, so ⌘C copies it and ⇧↵ opens its record.
  const hits = shallowRef<CellAt[]>([])
  // Columns with hits per result row, for the cell backgrounds.
  const hitCells = shallowRef(new Map<number, Set<number>>())
  const current = ref(-1)
  // After rendering, when the table has taken over the new sorting, filters and columns. The current hit stays when
  // only the table changed: the grid was mounted again.
  watch(
    [matcher, table, data, sorting, columnFilters, globalFilter, columnVisibility, columnPinning],
    (now, before) => {
      if (!before || now.some((value, i) => i !== 1 && value !== before[i])) current.value = -1
      const match = matcher.value
      const api = table.value?.tableApi
      const found: CellAt[] = []
      const cells = new Map<number, Set<number>>()
      if (typeof match === 'function' && api) {
        const ids = api.getVisibleLeafColumns().map((c) => c.id)
        const rows = api.getRowModel().rows
        for (let r = 0; r < rows.length && found.length < MAX_HITS; r++) {
          const { index, cells: values } = rows[r]!.original
          ids.forEach((id, c) => {
            const value = id === '#' ? null : values[Number(id)]
            if (value != null && found.length < MAX_HITS && match(cellText(value))) {
              found.push({ row: r, col: c })
              if (!cells.has(index)) cells.set(index, new Set())
              cells.get(index)!.add(Number(id))
            }
          })
        }
      }
      hits.value = found
      hitCells.value = cells
    },
    { flush: 'post', immediate: true },
  )
  const hitCount = computed(() => hits.value.length)
  const hitsCapped = computed(() => hits.value.length >= MAX_HITS)

  // The next (1) or previous (-1) hit, wrapping around. Rows out of view are not rendered (the table is virtualized), so
  // it scrolls near the row first and then the cell into view.
  async function step(dir: 1 | -1) {
    const n = hits.value.length
    if (!n || !table.value) return
    current.value = current.value < 0 ? (dir > 0 ? 0 : n - 1) : (current.value + dir + n) % n
    const hit = hits.value[current.value]!
    anchor.value = head.value = hit
    const scroller = table.value.$el
    const cell = () => scroller.querySelector<HTMLTableRowElement>(`tr[data-index="${hit.row}"]`)?.cells[hit.col]
    if (!cell()) {
      scroller.scrollTop = hit.row * gridRowHeight(useSettings().settings.value.display.density)
      for (let i = 0; i < 5 && !cell(); i++) await new Promise(requestAnimationFrame)
    }
    cell()?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  return proxyRefs({
    /** Tells the views apart, as the key of the grid that renders one. */
    id: ++views,
    result: computed(result),
    edits,
    changeCount,
    cutCell,
    cutFullValue,
    cutCount,
    data,
    sorting,
    columnPinning,
    columnVisibility,
    columnSizing,
    columnFilters,
    scroll,
    table,
    globalFilter,
    globalFilterOptions,
    filteredCount,
    shownView,
    anchor,
    head,
    shownRows,
    range,
    selection,
    rangeValues,
    selectionSummary,
    hitCells,
    hitCount,
    hitsCapped,
    current,
    step,
  })
}

export type GridView = ReturnType<typeof useGridView>
