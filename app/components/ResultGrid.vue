<!-- Result grid: sorting, filters, pinned and hidden columns, selection, copy, masking and in-place editing -->
<script setup lang="ts">
/* eslint-disable vue/no-mutating-props -- `view` is the grid's state owned by its tab (useGridView), changed in place on purpose. */
import type { TableRow } from '@nuxt/ui'
import type { CellValue, CutCell, ResultSet } from '#core'
import { insertSql } from '~~/core/sql/literals.ts'
import { csvLine, markdownRow } from '~~/core/values/model.ts'
import type { GridEdit } from '~/composables/grid-edits'
import type { CellAt, GridTable, GridView } from '~/composables/grid-view'
import type { EditColumn, EditValue } from '~/utils/table-edit'
import type { GridRow as Row } from '~/utils/grid-cells'
import type { SplitDialect } from '~/utils/sql-split'

// `insertTarget`: dialect and table of the row menu's INSERT statement; without it the item is disabled.
const props = defineProps<{
  /** What the grid shows and its state, kept by the tab while the grid is not mounted (composables/grid-view.ts). */
  view?: GridView
  /** Shown without a tab's view (the data import's preview), with a view of the grid's own. */
  result?: ResultSet
  insertTarget?: { dialect: SplitDialect; table: string[] }
  /** Set when the result can be edited (see QueryPanel); `save` runs the reviewed statements. */
  edit?: GridEdit
  /** Connection whose PII masking the headers show and their menus change. */
  maskConnectionId?: string
  /** Opens the profile of a column (index in `result.columns`), from its header menu. */
  profile?: (column: number) => void
}>()
const { t, locale } = useI18n()
const { macOS } = useKbd()
// Separator and quoting of the CSV copy as chosen in the settings dialog.
const { settings } = useSettings()

const view =
  props.view ??
  useGridView(
    () => props.result!,
    () => undefined,
    () => undefined,
  )
const shown = computed(() => view.result)
const { edits, cutCell, cutFullValue, shownRows, rangeValues } = view
const { changes, resetChanges, currentValue, setValue, addRow, rowActions } = edits

// The cells of a result row with the full values of its cut cells.
async function fullCells(index: number): Promise<CellValue[]> {
  const cells = [...shown.value.rows[index]!]
  await Promise.all(cells.map(async (_, col) => (cells[col] = (await cutFullValue(index, col)) ?? cells[col]!)))
  return cells
}

// Only whether editing is possible goes into `columns`, which is rebuilt when this changes.
const editable = computed(() => !!props.edit)

// The table has a fixed layout of exactly the column sizes, which pinned offsets and resizing rely on.
const table = useTemplateRef<GridTable>('table')
const tableWidth = computed(() => (table.value ? `${table.value.tableApi.getTotalSize()}px` : undefined))
// The view finds the rows as shown through the table; the scroll position is kept for the next mount.
watch(table, (value) => (view.table = value ?? undefined), { immediate: true })
onMounted(async () => {
  await nextTick()
  table.value?.$el.scrollTo(view.scroll.left, view.scroll.top)
})
onBeforeUnmount(() => {
  const el = table.value?.$el
  if (el) Object.assign(view.scroll, { top: el.scrollTop, left: el.scrollLeft })
  view.table = undefined
})

const { isMasked, setMasked } = useMasking()
const display = computed(() => settings.value.display)
const { columns, filtering } = useGridColumns(
  () => shown.value,
  editable,
  edits,
  () => table.value?.$el,
  (index, col) => !!view.selection?.rows.has(index) && view.selection.cols.has(col),
  (index, col) => !!view.hitCells.get(index)?.has(col),
  () => {
    const id = props.maskConnectionId
    if (!id) return undefined
    return {
      isMasked: (name) => isMasked(id, name),
      setMasked: (name, masked) => setMasked(id, name, masked).catch((e) => toastError(t('grid.maskFailed'), e)),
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
  if (!e.shiftKey || !view.anchor) view.anchor = cell
  view.head = cell
  dragging = true
  window.addEventListener('mouseup', () => (dragging = false), { once: true })
}
function onMouseover(e: MouseEvent) {
  const cell = dragging ? cellAt(e) : undefined
  if (cell) view.head = cell
}

function onKeydown(e: KeyboardEvent) {
  const mod = macOS.value ? e.metaKey : e.ctrlKey
  const key = e.key.toLowerCase()
  if (mod && key === 'c' && view.range) copySelection()
  else if (mod && key === 'v' && props.edit && view.range) paste()
  else if (e.shiftKey && key === 'enter' && view.head) record.value = view.head.row
  else return
  e.preventDefault()
}

async function copySelection() {
  const { rows, cols } = view.range!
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
  const names = cols.map((col) => shown.value.columns[col]!.name)
  const text = toTsv(values)
  // A single cell stays plain text: pasted into a sentence, a table with a header would be in the way.
  await (rows.length * cols.length === 1
    ? copyText(text)
    : copyTable(toHtmlTable(names, values, nullDisplayText(display.value)), text))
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
  const top = Math.min(view.anchor!.row, view.head!.row)
  const left = Math.min(view.anchor!.col, view.head!.col)
  parseTsv(await navigator.clipboard.readText()).forEach((fields, i) => {
    const row = rows[top + i]
    if (!row) addRow()
    const index = row ? row.original.index : shown.value.rows.length + changes.inserted.length - 1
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
defineDialog(
  () => record.value !== undefined,
  () => (record.value = undefined),
)
const recordView = computed(() => {
  const rows = shownRows()
  const index = record.value === undefined ? undefined : rows[record.value]?.original.index
  if (index === undefined) return undefined
  const canEdit = !!props.edit && !changes.deleted.has(index)
  return {
    index,
    count: rows.length,
    values: shown.value.columns.map((_, col) => currentValue(index, col)),
    editable: shown.value.columns.map((_, col) => canEdit && !!props.edit!.target.columns[col]),
  }
})

// Desktop app only: a native context menu. In the browser the browser's own menu stays.
// Copying uses the row as shown when the menu opened; showing and editing do nothing once a newer result replaced it
// (loading more rows keeps the columns and the row indexes).
function onRowContextmenu(e: Event, row: TableRow<Row>) {
  const { columns } = shown.value
  const current = () => shown.value.columns === columns
  const live = (action: () => unknown) => () => (current() ? action() : undefined)
  const col = cellColumn(e, row)
  const index = row.original.index
  const column = col === undefined ? undefined : props.edit?.target.columns[col]
  const td = (e.target as Element).closest('td')
  const isNew = index >= shown.value.rows.length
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
    { label: t('grid.copySelection'), enabled: !!view.range, action: copySelection },
    { label: t('grid.showValue'), enabled: col !== undefined, action: live(() => showDetail(row, col!)) },
    { label: t('grid.showRecord'), action: live(() => (record.value = position)) },
    'separator',
    {
      label: t('grid.copyJson'),
      action: async () => {
        const full = await rowCells()
        return copyText(JSON.stringify(Object.fromEntries(columns.map((c, i) => [c.name, full[i] ?? null])), null, 2))
      },
    },
    {
      label: t('grid.copyCsv'),
      action: async () => {
        const full = await rowCells()
        return copyText(
          [columns.map((c) => c.name), full].map((fields) => csvLine(fields, settings.value.csv)).join('\r\n'),
        )
      },
    },
    {
      label: t('grid.copyMarkdown'),
      action: async () =>
        copyText(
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
        return copyText(`${insertSql(target.dialect, target.table, columns, [await rowCells()])};`)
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
  ]).catch((e) => toastError(t('common.actionFailed'), e))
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
  const row = index !== undefined ? shownRows()[Number(index)] : undefined
  const col = row && cellColumn(e, row)
  if (col === undefined) return
  const anchor = (e.target as Element).closest('td')
  if (props.edit?.target.columns[col] && anchor && !changes.deleted.has(row!.original.index)) {
    void openEditor(row!.original.index, col, anchor)
  } else showDetail(row!, col)
}

const detailOpen = ref(false)
defineDialog(
  () => detailOpen.value,
  () => (detailOpen.value = false),
)
// `cut`: the value is still the cut one (its full value is being fetched, or could not be).
const detail = shallowRef<{ column: ResultSet['columns'][number]; value: CellValue; cut?: CutCell }>()
async function showDetail(row: TableRow<Row>, col: number) {
  const { index, cells } = row.original
  const opened = { column: shown.value.columns[col]!, value: cells[col] ?? null, cut: cutCell(index, col) }
  detail.value = opened
  detailOpen.value = true
  const full = cutFullValue(index, col)
  if (!full) return
  const value = await full.catch(() => undefined)
  if (value !== undefined && detail.value === opened) detail.value = { ...opened, value, cut: undefined }
}

const toast = useToast()
// NULL is copied as an empty string; the text "NULL" would be indistinguishable from a real value.
async function copyValue(value: CellValue) {
  await copyText(value === null ? '' : detailText(value))
  toast.add({ title: t('grid.valueCopied'), color: 'success', icon: 'i-lucide-check' })
}

const review = useTemplateRef('review')
</script>

<template>
  <div ref="root" class="flex h-full flex-col outline-none" tabindex="-1" data-tour="grid" @keydown="onKeydown">
    <UTable
      ref="table"
      v-model:sorting="view.sorting"
      v-model:column-pinning="view.columnPinning"
      v-model:column-visibility="view.columnVisibility"
      v-model:column-sizing="view.columnSizing"
      v-model:column-filters="view.columnFilters"
      :global-filter="view.globalFilter"
      :global-filter-options="view.globalFilterOptions"
      :column-sizing-options="{ columnResizeMode: 'onChange' }"
      :data="view.data"
      :columns="columns"
      :virtualize="{ estimateSize: gridRowHeight(display.density), overscan: 20 }"
      :on-contextmenu="isDesktop ? onRowContextmenu : undefined"
      sticky="header"
      :class="['min-h-0 flex-1', display.zebra && 'grid-zebra']"
      :style="{ '--grid-width': tableWidth }"
      :ui="{
        base: 'font-mono text-(length:--font-size) table-fixed min-w-0 w-(--grid-width)',
        // On the cells, not the row: pinned cells have an opaque background of their own. Mixed with the
        // page background so it stays opaque, too.
        tbody: '[&>tr:hover>td]:bg-[color-mix(in_oklab,var(--ui-primary)_12%,var(--ui-bg))]',
        th: 'px-2 py-1.5 whitespace-nowrap overflow-hidden bg-elevated',
        // The scroll margin keeps a cell scrolled into view by the search clear of the sticky header.
        td: `px-2 whitespace-nowrap truncate scroll-mt-8 ${display.density === 'compact' ? 'py-0.5' : 'py-1'}`,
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
      <template v-if="view.changeCount">
        <span class="ml-auto shrink-0">{{
          t('grid.changes', { n: view.changeCount.toLocaleString(locale) }, view.changeCount)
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
      :columns="shown.columns"
      :record="recordView"
      @edit="(col, anchor) => openEditor(recordView!.index, col, anchor)"
    />
    <GridColumnFilter v-model="filtering" />
    <GridCellEditor
      ref="editor"
      :target="edit?.target"
      :row-count="shown.rows.length"
      :current-value="currentValue"
      @apply="setValue"
    />
    <GridReviewModal ref="review" :edit="edit" :rows="shown.rows" :changes="changes" @saved="resetChanges" />
  </div>
</template>
