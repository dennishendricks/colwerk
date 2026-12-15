<!-- Result grid: sorting, filters, pinned and hidden columns, selection, copy, masking and in-place editing -->
<script setup lang="ts">
import type { TableRow } from '@nuxt/ui'
import type { CellValue, CutCell, ResultColumn, ResultSet } from '#core'
import { insertSql } from '~~/core/sql/literals.ts'
import { cellText, csvLine, markdownRow } from '~~/core/values/model.ts'
import type { GridEdit } from '~/composables/grid-edits'
import type { EditColumn, EditValue } from '~/utils/table-edit'
import type { GridColumn as Column, GridRow as Row } from '~/utils/grid-cells'
import { type GridSearch, searchMatcher } from '~/utils/grid-search'
import type { SplitDialect } from '~/utils/sql-split'

// `insertTarget`: dialect and table of the row menu's INSERT statement; without it the item is disabled.
const props = defineProps<{
  result: ResultSet
  insertTarget?: { dialect: SplitDialect; table: string[] }
  /** Set when the result can be edited (see QueryPanel); `save` runs the reviewed statements. */
  edit?: GridEdit
  /** Connection whose PII masking the headers show and their menus change. */
  maskConnectionId?: string
  /** Search of the caller's search panel; undefined while the panel is closed. */
  search?: GridSearch
  /** Opens the profile of a column (index in `result.columns`), from its header menu. */
  profile?: (column: number) => void
  /** Fetches the full value of a cell the server cut (`result.cut`, core/session/result-limits.ts). */
  fullValue?: (cell: CutCell) => Promise<CellValue>
}>()
const { t, locale } = useI18n()
const { macOS } = useKbd()
// Separator and quoting of the CSV copy as chosen in the settings dialog.
const { settings } = useSettings()

// Cells the server cut, by row and column. Their full value is fetched where it is shown whole, copied or edited, so a
// cut value is never written back.
const cutCells = computed(() => {
  const byRow = new Map<number, Map<number, CutCell>>()
  for (const c of props.result.cut ?? []) {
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
  if (!props.fullValue) return Promise.reject(new Error('no full value'))
  return props.fullValue(cut).catch((e) => {
    toast.add({
      title: t('grid.fullValueFailed'),
      description: errorMessage(e),
      color: 'error',
      icon: 'i-lucide-circle-alert',
    })
    throw e
  })
}
// The cells of a result row with the full values of its cut cells.
async function fullCells(index: number): Promise<CellValue[]> {
  const cells = [...props.result.rows[index]!]
  await Promise.all(cells.map(async (_, col) => (cells[col] = (await cutFullValue(index, col)) ?? cells[col]!)))
  return cells
}

// Pending edits (#60): nothing is written until "Save".
const edits = useGridEdits(
  () => props.result,
  () => props.edit?.target,
  cutFullValue,
)
const { changes, changeCount, resetChanges, currentValue, setValue, addRow, rowActions } = edits

const resultRows = computed<Row[]>(() => props.result.rows.map((cells, index) => ({ index, cells })))
// New rows follow the result rows; DEFAULT is NULL for sorting.
const data = computed<Row[]>(() =>
  changes.inserted.length
    ? [
        ...resultRows.value,
        ...changes.inserted.map((values, i) => ({
          index: props.result.rows.length + i,
          cells: values.map((v) => ('value' in v ? v.value : null)),
        })),
      ]
    : resultRows.value,
)
// Only whether editing is possible goes into `columns`, which is rebuilt when this changes.
const editable = computed(() => !!props.edit)

const sorting = ref<{ id: string; desc: boolean }[]>([])
// The `#` column always stays at the left edge; columns pinned later are appended after it.
const columnPinning = ref<{ left: string[]; right: string[] }>({ left: ['#'], right: [] })
const columnVisibility = ref<Record<string, boolean>>({})
const columnSizing = ref<Record<string, number>>({})
const columnFilters = ref<{ id: string; value: unknown }[]>([])
// Column ids are positions, so state of the previous result must not carry over. Loaded more rows keep the columns,
// and with them sorting, filters and pending edits.
watch(
  () => props.result.columns,
  () => {
    sorting.value = []
    columnPinning.value = { left: ['#'], right: [] }
    columnVisibility.value = {}
    columnSizing.value = {}
    columnFilters.value = []
    filtering.value = undefined
    editor.value?.close()
    resetChanges()
  },
)

// Searching 100k rows on every keystroke would make typing lag.
const applied = shallowRef(props.search && { ...props.search })
let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(
  () => props.search && { ...props.search },
  (search) => {
    clearTimeout(searchTimer)
    searchTimer = setTimeout(() => (applied.value = search), 200)
  },
)
onBeforeUnmount(() => clearTimeout(searchTimer))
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
function view(): { columns: ResultColumn[]; rows: CellValue[][] } {
  const api = table.value!.tableApi
  const indices = api
    .getVisibleLeafColumns()
    .filter((c) => c.id !== '#')
    .map((c) => Number(c.id))
  return {
    columns: indices.map((i) => props.result.columns[i]!),
    rows: api.getRowModel().rows.map((row) => indices.map((i) => row.original.cells[i] ?? null)),
  }
}

// The table has a fixed layout of exactly the column sizes, which pinned offsets and resizing rely on.
const table = useTemplateRef<{
  $el: HTMLElement
  tableApi: {
    getTotalSize(): number
    getVisibleLeafColumns(): { id: string }[]
    getRowModel(): { rows: TableRow<Row>[] }
    getFilteredRowModel(): { rows: unknown[] }
  }
}>('table')
const ROW_HEIGHT = 29
const tableWidth = computed(() => (table.value ? `${table.value.tableApi.getTotalSize()}px` : undefined))

const { isMasked, setMasked } = useMasking()
const { columns, filtering } = useGridColumns(
  () => props.result,
  editable,
  edits,
  () => table.value?.$el,
  (index, col) => !!selection.value?.rows.has(index) && selection.value.cols.has(col),
  (index, col) => !!hitCells.value.get(index)?.has(col),
  () => {
    const id = props.maskConnectionId
    if (!id) return undefined
    return {
      isMasked: (name) => isMasked(id, name),
      setMasked: (name, masked) =>
        setMasked(id, name, masked).catch((e) =>
          toast.add({
            title: t('grid.maskFailed'),
            description: errorMessage(e),
            color: 'error',
            icon: 'i-lucide-circle-alert',
          }),
        ),
    }
  },
  () => props.profile,
  cutCell,
)
const editor = useTemplateRef('editor')
// The editor of a cut cell starts with its full value; without it the cell is not edited.
async function openEditor(index: number, col: number, anchor: Element) {
  const full = changes.updated.get(index)?.has(col) ? undefined : cutFullValue(index, col)
  try {
    editor.value!.open(index, col, anchor, full && (await full))
  } catch {
    // Shown by cutFullValue.
  }
}

// Range selection, by dragging or shift+click: positions in the shown rows and in `getVisibleCells()` (0 is `#`).
type CellAt = { row: number; col: number }
const anchor = shallowRef<CellAt>()
const head = shallowRef<CellAt>()
// Positions change meaning with the order, filter and columns.
watch([() => props.result, sorting, columnFilters, globalFilter, columnVisibility, columnPinning], () => {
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
const MAX_HITS = 10_000
const hits = shallowRef<CellAt[]>([])
// Columns with hits per result row, for the cell backgrounds.
const hitCells = shallowRef(new Map<number, Set<number>>())
const current = ref(-1)
// After rendering, when the table has taken over the new sorting, filters and columns.
watch(
  [matcher, () => table.value, data, sorting, columnFilters, globalFilter, columnVisibility, columnPinning],
  () => {
    current.value = -1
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
const cutCount = computed(() => props.result.cut?.length ?? 0)

// The next (1) or previous (-1) hit, wrapping around. Rows out of view are not rendered (the table is virtualized), so
// it scrolls near the row first and then the cell into view.
async function step(dir: 1 | -1) {
  const n = hits.value.length
  if (!n) return
  current.value = current.value < 0 ? (dir > 0 ? 0 : n - 1) : (current.value + dir + n) % n
  const hit = hits.value[current.value]!
  anchor.value = head.value = hit
  const scroller = table.value!.$el as HTMLElement
  const cell = () => scroller.querySelector<HTMLTableRowElement>(`tr[data-index="${hit.row}"]`)?.cells[hit.col]
  if (!cell()) {
    scroller.scrollTop = hit.row * ROW_HEIGHT
    for (let i = 0; i < 5 && !cell(); i++) await new Promise(requestAnimationFrame)
  }
  cell()?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

defineExpose({ filteredCount, view, selectionSummary, hitCount, hitsCapped, current, step, changeCount, cutCount })

const root = useTemplateRef('root')
function cellAt(e: Event): CellAt | undefined {
  const td = (e.target as Element).closest('td')
  const row = td?.closest<HTMLElement>('tr[data-index]')?.dataset.index
  return td && row !== undefined && td.cellIndex > 0 ? { row: Number(row), col: td.cellIndex } : undefined
}
let dragging = false
function onMousedown(e: MouseEvent) {
  const cell = e.button === 0 ? cellAt(e) : undefined
  if (!cell) return
  // No text selection while dragging; the grid takes the focus for its keys instead.
  e.preventDefault()
  root.value!.focus({ preventScroll: true })
  if (!e.shiftKey || !anchor.value) anchor.value = cell
  head.value = cell
  dragging = true
  window.addEventListener('mouseup', () => (dragging = false), { once: true })
}
function onMouseover(e: MouseEvent) {
  const cell = dragging ? cellAt(e) : undefined
  if (cell) head.value = cell
}

function onKeydown(e: KeyboardEvent) {
  const mod = macOS.value ? e.metaKey : e.ctrlKey
  const key = e.key.toLowerCase()
  if (mod && key === 'c' && range.value) copySelection()
  else if (mod && key === 'v' && props.edit && range.value) paste()
  else if (e.shiftKey && key === 'enter' && head.value) record.value = head.value.row
  else return
  e.preventDefault()
}

async function copySelection() {
  const { rows, cols } = range.value!
  const values = rangeValues()
  try {
    await Promise.all(
      rows.flatMap((index, r) =>
        cols.map(async (col, c) => {
          const full = changes.updated.get(index)?.has(col) ? undefined : cutFullValue(index, col)
          if (full) values[r]![c] = await full
        }),
      ),
    )
  } catch {
    return
  }
  await navigator.clipboard.writeText(toTsv(values))
  toast.add({ title: t('grid.cellsCopied'), color: 'success', icon: 'i-lucide-check' })
}

// Like the cell editor: text as typed, a boolean column true or false. An empty field is NULL where allowed, as
// copying writes NULL as an empty field.
function pastedValue(column: EditColumn, text: string): EditValue {
  if (!text && column.nullable) return { value: null }
  if (editorKind(column, props.edit!.target.dialect, text) === 'boolean') {
    return { value: ['true', '1'].includes(text.toLowerCase()) }
  }
  return { value: text }
}
// Tab-separated text (a spreadsheet's copy) from the range's top left cell on; rows past the end are added.
async function paste() {
  const { columns } = props.edit!.target
  const rows = shownRows()
  const ids = rows[0]!.getVisibleCells().map((c) => c.column.id)
  const top = Math.min(anchor.value!.row, head.value!.row)
  const left = Math.min(anchor.value!.col, head.value!.col)
  parseTsv(await navigator.clipboard.readText()).forEach((fields, i) => {
    const row = rows[top + i]
    if (!row) addRow()
    const index = row ? row.original.index : props.result.rows.length + changes.inserted.length - 1
    if (changes.deleted.has(index)) return
    fields.forEach((text, j) => {
      const id = ids[left + j]
      const column = id && id !== '#' ? columns[Number(id)] : undefined
      if (column) setValue(index, Number(id), pastedValue(column, text))
    })
  })
}

// Record view: the position of its row in the shown rows, undefined while closed.
const record = ref<number>()
const recordView = computed(() => {
  const rows = shownRows()
  const index = record.value === undefined ? undefined : rows[record.value]?.original.index
  if (index === undefined) return undefined
  const canEdit = !!props.edit && !changes.deleted.has(index)
  return {
    index,
    count: rows.length,
    values: props.result.columns.map((_, col) => currentValue(index, col)),
    editable: props.result.columns.map((_, col) => canEdit && !!props.edit!.target.columns[col]),
  }
})

// Desktop app only: a native context menu. In the browser the browser's own menu stays.
// Copying uses the row as shown when the menu opened; showing and editing do nothing once a newer result replaced it
// (loading more rows keeps the columns and the row indexes).
function onRowContextmenu(e: Event, row: TableRow<Row>) {
  const { columns } = props.result
  const current = () => props.result.columns === columns
  const live = (action: () => unknown) => () => (current() ? action() : undefined)
  const col = cellColumn(e, row)
  const index = row.original.index
  const column = col === undefined ? undefined : props.edit?.target.columns[col]
  const td = (e.target as Element).closest('td')
  const isNew = index >= props.result.rows.length
  const canEdit = !!column && !changes.deleted.has(index)
  const { cells } = row.original
  const position = Number((e.target as Element).closest<HTMLElement>('tr[data-index]')?.dataset.index)
  // New rows have no cut cells; the full values of cut cells only while the result is still the one shown.
  const rowCells = () => (isNew || !current() ? Promise.resolve(cells) : fullCells(index))
  showContextMenu(e as MouseEvent, [
    {
      label: t('grid.copyValue'),
      enabled: col !== undefined,
      action: async () => copyValue((current() ? await cutFullValue(index, col!) : undefined) ?? cells[col!] ?? null),
    },
    { label: t('grid.copySelection'), enabled: !!range.value, action: copySelection },
    { label: t('grid.showValue'), enabled: col !== undefined, action: live(() => showDetail(row, col!)) },
    { label: t('grid.showRecord'), action: live(() => (record.value = position)) },
    'separator',
    {
      label: t('grid.copyJson'),
      action: async () => {
        const full = await rowCells()
        return navigator.clipboard.writeText(
          JSON.stringify(Object.fromEntries(columns.map((c, i) => [c.name, full[i] ?? null])), null, 2),
        )
      },
    },
    {
      label: t('grid.copyCsv'),
      action: async () => {
        const full = await rowCells()
        return navigator.clipboard.writeText(
          [columns.map((c) => c.name), full].map((fields) => csvLine(fields, settings.value.csv)).join('\r\n'),
        )
      },
    },
    {
      label: t('grid.copyMarkdown'),
      action: async () =>
        navigator.clipboard.writeText(
          markdownRow(
            columns.map((c) => c.name),
            await rowCells(),
          ),
        ),
    },
    {
      label: t('grid.copyInsert'),
      enabled: !!props.insertTarget,
      action: async () => {
        const target = props.insertTarget!
        return navigator.clipboard.writeText(`${insertSql(target.dialect, target.table, columns, [await rowCells()])};`)
      },
    },
    ...(props.edit
      ? [
          'separator' as const,
          { label: t('grid.editValue'), enabled: canEdit, action: live(() => openEditor(index, col!, td!)) },
          {
            label: t('grid.setNull'),
            enabled: canEdit && column!.nullable,
            action: live(() => setValue(index, col!, { value: null })),
          },
          {
            label: t('grid.setDefault'),
            enabled: canEdit && (isNew || canUpdateToDefault(props.edit.target.dialect)),
            action: live(() => setValue(index, col!, { default: true })),
          },
          ...rowActions(index).map((a) => ({ ...a, action: live(a.action) })),
        ]
      : []),
  ]).catch((e) =>
    toast.add({
      title: t('common.actionFailed'),
      description: errorMessage(e),
      color: 'error',
      icon: 'i-lucide-circle-alert',
    }),
  )
}

// Cells are rendered in `getVisibleCells()` order, so the td's position identifies the column even
// with pinned or hidden columns. The `#` column has no value.
function cellColumn(e: Event, row: TableRow<Row>) {
  const td = (e.target as Element).closest('td')
  const id = td && row.getVisibleCells()[td.cellIndex]?.column.id
  return id && id !== '#' ? Number(id) : undefined
}

// One listener on the table instead of one per cell; rows carry their index in the row model.
function onDblclick(e: MouseEvent) {
  const index = (e.target as Element).closest<HTMLElement>('tr[data-index]')?.dataset.index
  const row = index !== undefined ? table.value?.tableApi.getRowModel().rows[Number(index)] : undefined
  const col = row && cellColumn(e, row)
  if (col === undefined) return
  const anchor = (e.target as Element).closest('td')
  if (props.edit?.target.columns[col] && anchor && !changes.deleted.has(row!.original.index)) {
    void openEditor(row!.original.index, col, anchor)
  } else showDetail(row!, col)
}

const detailOpen = ref(false)
// `cut`: the value is still the cut one (its full value is being fetched, or could not be).
const detail = shallowRef<{ column: ResultSet['columns'][number]; value: CellValue; cut?: CutCell }>()
async function showDetail(row: TableRow<Row>, col: number) {
  const { index, cells } = row.original
  const shown = { column: props.result.columns[col]!, value: cells[col] ?? null, cut: cutCell(index, col) }
  detail.value = shown
  detailOpen.value = true
  const full = cutFullValue(index, col)
  if (!full) return
  const value = await full.catch(() => undefined)
  if (value !== undefined && detail.value === shown) detail.value = { ...shown, value, cut: undefined }
}

const toast = useToast()
// NULL is copied as an empty string; the text "NULL" would be indistinguishable from a real value.
async function copyValue(value: CellValue) {
  await navigator.clipboard.writeText(value === null ? '' : detailText(value))
  toast.add({ title: t('grid.valueCopied'), color: 'success', icon: 'i-lucide-check' })
}

const review = useTemplateRef('review')
</script>

<template>
  <div ref="root" class="flex h-full flex-col outline-none" tabindex="-1" data-tour="grid" @keydown="onKeydown">
    <UTable
      ref="table"
      v-model:sorting="sorting"
      v-model:column-pinning="columnPinning"
      v-model:column-visibility="columnVisibility"
      v-model:column-sizing="columnSizing"
      v-model:column-filters="columnFilters"
      :global-filter="globalFilter"
      :global-filter-options="globalFilterOptions"
      :column-sizing-options="{ columnResizeMode: 'onChange' }"
      :data="data"
      :columns="columns"
      :virtualize="{ estimateSize: ROW_HEIGHT, overscan: 20 }"
      :on-contextmenu="isDesktop ? onRowContextmenu : undefined"
      sticky="header"
      class="min-h-0 flex-1"
      :style="{ '--grid-width': tableWidth }"
      :ui="{
        base: 'font-mono text-(length:--font-size) table-fixed min-w-0 w-(--grid-width)',
        // On the cells, not the row: pinned cells have an opaque background of their own. Mixed with the
        // page background so it stays opaque, too.
        tbody: '[&>tr:hover>td]:bg-[color-mix(in_oklab,var(--ui-primary)_12%,var(--ui-bg))]',
        th: 'px-2 py-1.5 whitespace-nowrap overflow-hidden bg-elevated',
        // The scroll margin keeps a cell scrolled into view by the search clear of the sticky header.
        td: 'px-2 py-1 whitespace-nowrap truncate scroll-mt-8',
        empty: 'text-start',
      }"
      @dblclick="onDblclick"
      @mousedown="onMousedown"
      @mouseover="onMouseover"
    >
      <!-- The empty row spans all columns; the text sticks to the left edge so it stays in view when scrolled. -->
      <template #empty>
        <span class="sticky left-3 inline-block">{{ t('grid.noData') }}</span>
      </template>
    </UTable>
    <div
      v-if="edit"
      class="flex items-center gap-2 border-t border-default px-3 py-1.5 text-xs text-muted"
      data-tour="grid-edit"
    >
      <span class="truncate">{{ t('grid.editHint') }}</span>
      <UButton
        icon="i-lucide-plus"
        :label="t('grid.addRow')"
        size="xs"
        color="neutral"
        variant="outline"
        class="shrink-0"
        @click="addRow"
      />
      <template v-if="changeCount">
        <span class="ml-auto shrink-0">{{
          t('grid.changes', { n: changeCount.toLocaleString(locale) }, changeCount)
        }}</span>
        <UButton
          :label="t('grid.discard')"
          size="xs"
          color="neutral"
          variant="ghost"
          class="shrink-0"
          @click="resetChanges"
        />
        <UButton :label="t('grid.review')" size="xs" class="shrink-0" @click="review!.openReview()" />
      </template>
    </div>
    <GridCellDetail v-model:open="detailOpen" :detail="detail" @copy="copyValue" />
    <GridRecordView
      v-model:position="record"
      :columns="result.columns"
      :record="recordView"
      @edit="(col, anchor) => openEditor(recordView!.index, col, anchor)"
    />
    <GridColumnFilter v-model="filtering" />
    <GridCellEditor
      ref="editor"
      :target="edit?.target"
      :row-count="result.rows.length"
      :current-value="currentValue"
      @apply="setValue"
    />
    <GridReviewModal ref="review" :edit="edit" :rows="result.rows" :changes="changes" @saved="resetChanges" />
  </div>
</template>
