// Exporting and copying the shown result of a query tab, including the target of SQL INSERT statements
import type { ComputedRef, ShallowRef } from 'vue'
import type { ExportFormat, ResultSet } from '#core'
import { insertSql, maxInsertRows } from '~~/core/sql/literals.ts'
import { markdownTable, uniqueNames } from '~~/core/values/model.ts'
import type { Compression } from '~~/core/transfer/file-formats.ts'
import type { GridView } from './grid-view'
import { type PinnedResult, runOf } from './tab-run'
import type { QueryTab } from './tabs'

export function useResultExport(
  tab: QueryTab,
  shown: ComputedRef<ResultSet | undefined>,
  viewedPin: ComputedRef<PinnedResult | undefined>,
  grid: Readonly<ShallowRef<GridView | undefined>>,
) {
  const { dialectOf } = useConnections()
  const { exportResult } = useExecution()
  const { t, locale } = useI18n()
  const toast = useToast()
  const run = runOf(tab)

  const exportFormat = ref<ExportFormat>('csv')
  const exportCompression = ref<Compression | 'none'>('none')
  const exportScope = ref<'shown' | 'full'>('shown')
  // PII masking of the export (core/mcp/masking.ts): the columns it would mask, as a preview next to the checkbox.
  const exportMask = ref(false)
  const { isMasked } = useMasking()
  // Target of INSERT statements (export, copy): the only table of the shown statement, else a placeholder.
  const insertTable = ref('')
  const insertBatch = ref(100)
  const shownSource = computed(() => viewedPin.value?.source ?? run.source)
  const insertDialect = computed(() => dialectOf(shownSource.value?.connectionId))
  const defaultInsertTable = computed(() => {
    const source = shownSource.value
    const statement = shown.value?.statement
    if (!source || !statement) return 'export_table'
    const refs = referencedTables(source.sql.slice(statement.from, statement.to), insertDialect.value)
    return refs.length === 1 ? [refs[0]!.schema, refs[0]!.name].filter(Boolean).join('.') : 'export_table'
  })
  watch(shown, () => (insertTable.value = defaultInsertTable.value), { immediate: true })
  const maskedColumns = computed(
    () =>
      shown.value?.columns.filter((c) => isMasked(shownSource.value?.connectionId, c.name)).map((c) => c.name) ?? [],
  )
  const tableParts = (text: string) =>
    text
      .split('.')
      .map((p) => p.trim().replace(/^(["`[])(.*)["`\]]$/, '$2'))
      .filter(Boolean)
  const insertTarget = computed(() => ({
    dialect: insertDialect.value,
    table: tableParts(insertTable.value || defaultInsertTable.value),
  }))
  // The full result runs the statement of the shown result set again, which must not repeat side effects.
  const canExportFull = computed(() => {
    const source = viewedPin.value?.source ?? run.source
    const statement = shown.value?.statement
    return (
      !!source &&
      !!statement &&
      isReadOnlyStatement(source.sql.slice(statement.from, statement.to), dialectOf(source.connectionId))
    )
  })
  const scopeItems = computed(() => [
    { label: t('query.shownRows', { n: shown.value?.rows.length.toLocaleString(locale.value) }), value: 'shown' },
    canExportFull.value
      ? { label: t('query.fullResult'), value: 'full' }
      : { label: t('query.fullResultSelectOnly'), value: 'full', disabled: true },
  ])
  watch(canExportFull, (ok) => {
    if (!ok) exportScope.value = 'shown'
  })

  // Without truncation the shown rows are the full result, so there is no need to run the statement again.
  async function download() {
    const table = tableParts(insertTable.value)
    if (exportFormat.value === 'insert' && !table.length) {
      toast.add({ title: t('errors.insertTableRequired'), color: 'error', icon: 'i-lucide-circle-alert' })
      return
    }
    try {
      const saved = await exportResult(
        tab,
        exportFormat.value,
        exportScope.value === 'full' && canExportFull.value && !!shown.value?.truncated,
        viewedPin.value,
        { table, batchSize: insertBatch.value },
        exportMask.value,
        exportCompression.value === 'none' ? undefined : exportCompression.value,
      )
      if (saved)
        toast.add({
          title: t('query.exportSaved'),
          description: saved.masked.length
            ? `${saved.path} · ${t('query.exportMasked', { columns: saved.masked.join(', ') })}`
            : saved.path,
          color: 'success',
          icon: 'i-lucide-check',
        })
      else toast.add({ title: t('query.exportCancelled'), color: 'neutral', icon: 'i-lucide-square' })
    } catch (e) {
      toastError(t('query.exportFailed'), e)
    }
  }

  // The rows as the grid shows them (sorted, filtered, visible columns), up to COPY_CELLS cells: the clipboard text is
  // built in memory at once, unlike an export.
  const COPY_CELLS = 1_000_000
  async function copyAs(kind: 'markdown' | 'json' | 'insert') {
    const view = grid.value?.shownView()
    if (!view) return
    if (view.rows.length * view.columns.length > COPY_CELLS) {
      toast.add({ title: t('query.copyTooLarge'), color: 'warning', icon: 'i-lucide-triangle-alert' })
      return
    }
    const names = view.columns.map((c) => c.name)
    const keys = uniqueNames(names)
    const { rows } = view
    let text: string
    if (kind === 'markdown') text = markdownTable(names, rows)
    else if (kind === 'json') {
      text = JSON.stringify(
        rows.map((row) => Object.fromEntries(keys.map((k, i) => [k, row[i] ?? null]))),
        null,
        2,
      )
    } else {
      const { dialect, table } = insertTarget.value
      const columns = view.columns.map((c, i) => ({ name: keys[i]!, type: c.type }))
      const size = Math.min(insertBatch.value, maxInsertRows(dialect))
      const statements = []
      for (let i = 0; i < rows.length; i += size)
        statements.push(insertSql(dialect, table, columns, rows.slice(i, i + size)))
      text = statements.map((s) => `${s};`).join('\n\n')
    }
    await copyText(text)
    toast.add({
      title: t('query.copied', { n: rows.length }, rows.length),
      // Cut cells are copied as cut; the export writes them whole.
      description: grid.value?.cutCount ? t('query.copiedCut') : undefined,
      color: 'success',
      icon: 'i-lucide-check',
    })
  }
  const copyItems = [
    { label: 'Markdown', onSelect: () => copyAs('markdown') },
    { label: 'JSON', onSelect: () => copyAs('json') },
    { label: 'SQL INSERT', onSelect: () => copyAs('insert') },
  ]

  return {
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
  }
}
