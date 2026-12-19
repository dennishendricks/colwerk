// Column definitions of the result grid: header menus, resize handles, row menus, cell rendering, column filter.
import type { ContextMenuItem, DropdownMenuItem, TableColumn } from '@nuxt/ui'
import type { CutCell, ResultSet } from '#core'
import type { Ref } from 'vue'
import { UButton, UContextMenu, UDropdownMenu } from '#components'
import { cellText } from '~~/core/values/model.ts'
import type { GridEdits } from '~/composables/grid-edits'
import type { GridColumn as Column, GridRow as Row } from '~/utils/grid-cells'
import type { EditValue } from '~/utils/table-edit'

// `root`: the table element, in which the column filter finds the header button to anchor at.
// `masking`: PII masking of the result's connection (composables/masking.ts), shown in the headers and their menus.
// `selected`: whether a cell (result row and column index) is in the range selection; `hit`: whether it matches the search.
// `profile`: opens the profile of a column (index in the result), offered in its menu when set.
// `cutCell`: the cut of a cell whose value the server cut (core/session/result-limits.ts).
export function useGridColumns(
  result: () => ResultSet,
  editable: Ref<boolean>,
  edits: GridEdits,
  root: () => HTMLElement | undefined,
  selected: (index: number, col: number) => boolean,
  hit: (index: number, col: number) => boolean,
  masking?: () => { isMasked(name: string): boolean; setMasked(name: string, masked: boolean): void } | undefined,
  profile?: () => ((column: number) => void) | undefined,
  cutCell?: (index: number, col: number) => CutCell | undefined,
) {
  const { t, locale } = useI18n()
  const { settings } = useSettings()
  const { changes, pendingValue, rowActions } = edits

  const sizeStyle = ({ column }: { column: Column }) => ({ width: `${column.getSize()}px` })
  // Pinned headers are sticky, which already positions the resize handle.
  const headerClass = ({ column }: { column: Column }) => (column.getIsPinned() ? 'group' : 'group relative')
  const pinnedClass = ({ column }: { column: Column }) => (column.getIsPinned() ? 'bg-default' : '')
  // Important, so the row hover does not hide it; mixed with the page background, as pinned cells must stay opaque.
  const cellClass = ({ column, row }: { column: Column; row: { original: Row } }) =>
    selected(row.original.index, Number(column.id))
      ? 'bg-[color-mix(in_oklab,var(--ui-primary)_25%,var(--ui-bg))]!'
      : hit(row.original.index, Number(column.id))
        ? 'bg-[color-mix(in_oklab,var(--ui-warning)_30%,var(--ui-bg))]!'
        : pinnedClass({ column })

  const columns = computed<TableColumn<Row>[]>(() => [
    {
      id: '#',
      enableSorting: false,
      enableHiding: false,
      enablePinning: false,
      enableResizing: false,
      size: Math.max(44, Math.round(String(result().rows.length).length * CHAR_WIDTH + (editable.value ? 32 : 16))),
      meta: { style: { th: sizeStyle }, class: { td: pinnedClass } },
      header: ({ table }) =>
        h(
          UDropdownMenu,
          {
            items: table
              .getAllLeafColumns()
              .filter((c) => c.getCanHide())
              .map((c): DropdownMenuItem => ({
                label: result().columns[Number(c.id)]?.name,
                type: 'checkbox',
                checked: c.getIsVisible(),
                onUpdateChecked: (v: boolean) => c.toggleVisibility(v),
                onSelect: (e: Event) => e.preventDefault(),
              })),
            content: { align: 'start' },
            ui: { content: 'max-h-96' },
          },
          () =>
            h(UButton, {
              icon: 'i-lucide-columns-3',
              color: 'neutral',
              variant: 'ghost',
              size: 'xs',
              class: '-my-1',
              title: t('grid.toggleColumns'),
              'aria-label': t('grid.toggleColumns'),
            }),
        ),
      cell: ({ row }) =>
        editable.value
          ? h(UDropdownMenu, { items: rowItems(row.original.index), content: { align: 'start' } }, () =>
              h(UButton, {
                color: 'neutral',
                variant: 'ghost',
                size: 'xs',
                class: '-mx-1.5 -my-1 text-dimmed',
                label: String(row.original.index + 1),
                'aria-label': t('grid.rowActions'),
              }),
            )
          : h('span', { class: 'text-dimmed' }, row.original.index + 1),
    },
    ...result().columns.map((col, i): TableColumn<Row> => ({
      id: String(i),
      size: initialSize(col, i, result().rows),
      minSize: 40,
      // null → undefined, which `sortUndefined` keeps last in both directions.
      accessorFn: (row) => row.cells[i] ?? undefined,
      sortingFn: (a, b, id) => compareCells(a.getValue(id), b.getValue(id)),
      sortUndefined: 'last',
      sortDescFirst: false,
      filterFn: containsText,
      meta: { style: { th: sizeStyle }, class: { th: headerClass, td: cellClass } },
      header: ({ column, header }) => [
        // Click sorts, right-click or the menu button shown on hover opens the column menu.
        h(UContextMenu, { items: headerItems(column, col.name), content: { onCloseAutoFocus: openColumnFilter } }, () =>
          h(
            UButton,
            {
              color: 'neutral',
              variant: 'ghost',
              size: 'xs',
              class: '-mx-1.5 -my-1 font-semibold',
              title: col.type,
              icon: column.getIsFiltered()
                ? 'i-lucide-filter'
                : masking?.()?.isMasked(col.name)
                  ? 'i-lucide-shield'
                  : undefined,
              'data-column': column.id,
              onClick: column.getToggleSortingHandler(),
              trailingIcon: sortIcon(column.getIsSorted()) ?? (column.getIsPinned() ? 'i-lucide-pin' : undefined),
            },
            () => [col.name, h('span', { class: 'font-normal text-dimmed' }, col.type)],
          ),
        ),
        h(
          UDropdownMenu,
          { items: headerItems(column, col.name), content: { align: 'end', onCloseAutoFocus: openColumnFilter } },
          () =>
            h(UButton, {
              icon: 'i-lucide-chevron-down',
              color: 'neutral',
              variant: 'ghost',
              size: 'xs',
              class: [
                'absolute top-1/2 right-1.5 -translate-y-1/2 bg-elevated opacity-0',
                'group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100',
              ],
              title: t('grid.columnMenu'),
              'aria-label': t('grid.columnMenu'),
            }),
        ),
        h('div', {
          class: [
            'absolute inset-y-0 right-0 w-1 cursor-col-resize touch-none select-none hover:bg-primary',
            column.getIsResizing() && 'bg-primary',
          ],
          title: t('grid.resize'),
          onMousedown: header.getResizeHandler(),
          onTouchstart: header.getResizeHandler(),
          onDblclick: () => column.resetSize(),
        }),
      ],
      cell: ({ row }) => {
        const { index, cells } = row.original
        const isNew = index >= result().rows.length
        const pending = pendingValue(index, i)
        const state = changes.deleted.has(index) ? 'deleted' : isNew ? 'new' : pending ? 'updated' : undefined
        const value = pending ?? { value: cells[i] ?? null }
        return renderCell(value, col.type, state, pending ? undefined : cutCell?.(index, i))
      },
    })),
  ])

  function sortIcon(sorted: false | 'asc' | 'desc') {
    if (sorted === 'asc') return 'i-lucide-arrow-up-narrow-wide'
    if (sorted === 'desc') return 'i-lucide-arrow-down-wide-narrow'
  }

  function headerItems(column: Column, name: string): ContextMenuItem[][] {
    const sorted = column.getIsSorted()
    const pinned = column.getIsPinned()
    const mask = masking?.()
    const masked = mask?.isMasked(name)
    return [
      [
        {
          label: t('grid.sortAsc'),
          icon: 'i-lucide-arrow-up-narrow-wide',
          onSelect: () => column.toggleSorting(false),
        },
        {
          label: t('grid.sortDesc'),
          icon: 'i-lucide-arrow-down-wide-narrow',
          onSelect: () => column.toggleSorting(true),
        },
        ...(sorted ? [{ label: t('grid.clearSort'), icon: 'i-lucide-x', onSelect: () => column.clearSorting() }] : []),
      ],
      [
        ...(pinned !== 'left'
          ? [{ label: t('grid.pinLeft'), icon: 'i-lucide-pin', onSelect: () => column.pin('left') }]
          : []),
        ...(pinned !== 'right'
          ? [{ label: t('grid.pinRight'), icon: 'i-lucide-pin', onSelect: () => column.pin('right') }]
          : []),
        ...(pinned ? [{ label: t('grid.unpin'), icon: 'i-lucide-pin-off', onSelect: () => column.pin(false) }] : []),
      ],
      [
        { label: t('grid.filter'), icon: 'i-lucide-filter', onSelect: () => (pendingFilter = column) },
        ...(profile?.()
          ? [
              {
                label: t('grid.profile'),
                icon: 'i-lucide-chart-column',
                onSelect: () => profile()?.(Number(column.id)),
              },
            ]
          : []),
        ...(column.getIsFiltered()
          ? [
              {
                label: t('grid.removeFilter'),
                icon: 'i-lucide-filter-x',
                onSelect: () => column.setFilterValue(undefined),
              },
            ]
          : []),
      ],
      [
        { label: t('grid.hide'), icon: 'i-lucide-eye-off', onSelect: () => column.toggleVisibility(false) },
        ...(mask
          ? [
              {
                label: t(masked ? 'grid.unmaskColumn' : 'grid.maskColumn'),
                icon: masked ? 'i-lucide-shield-off' : 'i-lucide-shield',
                onSelect: () => mask.setMasked(name, !masked),
              },
            ]
          : []),
      ],
    ]
  }

  // One popover for all column filters, anchored at the header button. It opens only once the menu
  // has closed, because the menu returning focus to its trigger would dismiss it right away.
  const filtering = shallowRef<{ column: Column; anchor: Element }>()
  let pendingFilter: Column | undefined
  function openColumnFilter(e: Event) {
    const column = pendingFilter
    pendingFilter = undefined
    const anchor = column && root()?.querySelector(`[data-column="${column.id}"]`)
    if (!column || !anchor) return
    e.preventDefault()
    filtering.value = { column, anchor }
  }

  const rowItems = (index: number): DropdownMenuItem[] =>
    rowActions(index).map(({ label, icon, action }) => ({ label, icon, onSelect: action }))

  // The cell's vertical padding (ResultGrid.vue), which the background of a changed cell covers too.
  const CELL_PADDING_Y = { normal: '-my-1 py-1', compact: '-my-0.5 py-0.5' }
  const STATE_CLASS = {
    updated: 'bg-warning/15',
    new: 'bg-success/10',
    deleted: 'line-through text-dimmed bg-error/10',
  }
  // Changed cells get a background across the whole cell. The tooltip shows at most TITLE_CHARS of a long value,
  // and the raw value of a formatted one.
  const TITLE_CHARS = 2000
  function renderCell(value: EditValue, type: string, state?: keyof typeof STATE_CLASS, cut?: CutCell) {
    const display = settings.value.display
    const raw = 'value' in value && value.value !== null ? value.value : undefined
    const text = raw === undefined ? undefined : cut ? cellText(raw) : displayText(raw, type, display)
    const title = cut
      ? t('grid.cutValue', { n: cut.length.toLocaleString(locale.value) })
      : text && text.length > 80
        ? text.length > TITLE_CHARS
          ? `${text.slice(0, TITLE_CHARS)}…`
          : text
        : raw !== undefined && text !== cellText(raw)
          ? cellText(raw)
          : undefined
    const content =
      'default' in value
        ? h('span', { class: 'italic text-dimmed' }, 'DEFAULT')
        : text === undefined
          ? display.nullDisplay === 'empty'
            ? h('span', { 'aria-label': 'NULL' })
            : h('span', { class: 'italic text-dimmed' }, display.nullDisplay === 'custom' ? display.nullText : 'NULL')
          : h('span', { title }, text.length > 200 || cut ? `${text.slice(0, 200)}…` : text)
    return state
      ? h('span', { class: ['block -mx-2 truncate px-2', CELL_PADDING_Y[display.density], STATE_CLASS[state]] }, [
          content,
        ])
      : content
  }

  return { columns, filtering }
}
