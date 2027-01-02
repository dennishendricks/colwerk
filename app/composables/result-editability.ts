// Whether a query tab's current result can be edited in the grid, resolved from the schema (#60)
import type { ComputedRef } from 'vue'
import type { ResultSet } from '#core'
import type { EditBlock, EditTarget } from '~/utils/table-edit'
import { type PinnedResult, runOf } from './tab-run'
import type { QueryTab } from './tabs'

export function useResultEditability(
  tab: QueryTab,
  currentSet: ComputedRef<ResultSet | undefined>,
  viewedPin: ComputedRef<PinnedResult | undefined>,
) {
  const { connectionOf } = useConnections()
  const { run, applyEdits } = useExecution()
  const { loadSchemas, loadTables, loadColumns, loadIndexes, keyOf, defaultSchema, state } = useSchema()
  const { t, locale } = useI18n()
  const toast = useToast()
  const tabRun = runOf(tab)

  const edit = shallowRef<{ target: EditTarget } | { block: EditBlock; columns?: string[] }>()
  // The result belongs to the connection it ran on, even if the tab has switched since.
  const sourceConnection = computed(() => connectionOf(tabRun.source?.connectionId))
  watch([currentSet, viewedPin, () => tabRun.compare, sourceConnection], resolveEdit, { immediate: true })

  async function resolveEdit() {
    edit.value = undefined
    const set = currentSet.value
    const { source } = tabRun
    const conn = sourceConnection.value
    if (!set?.columns.length || viewedPin.value || tabRun.compare || !source || !conn) return
    const blocker = editBlocker(conn)
    if (blocker) return void (edit.value = { block: blocker })
    const st = set.statement
    const dialect = sqlDialect(conn.dialect)
    const sql = st && source.sql.slice(st.from, st.to)
    const ref = sql ? singleTableSource(sql, dialect) : undefined
    if (!sql || !ref) return void (edit.value = { block: 'query' })
    const target = { connectionId: source.connectionId, database: source.database }
    const s = state(target)
    if (!s.schemas) await loadSchemas(target)
    const schema = ref.schema ?? defaultSchema(target)
    if (set !== currentSet.value) return
    if (!schema) return void (edit.value = { block: 'query' })
    if (!s.tables[schema]) await loadTables(target, schema)
    if (set !== currentSet.value) return
    const tables = s.tables[schema] ?? []
    const table =
      tables.find((x) => x.name === ref.name) ?? tables.find((x) => x.name.toLowerCase() === ref.name.toLowerCase())
    if (!table) return void (edit.value = { block: 'query' })
    if (table.kind !== 'table') return void (edit.value = { block: 'view' })
    await Promise.all([loadColumns(target, schema, table.name), loadIndexes(target, schema, table.name)])
    if (set !== currentSet.value) return
    const columns = s.columns[keyOf(schema, table.name)]
    const indexes = s.indexes[keyOf(schema, table.name)]
    edit.value =
      columns && indexes
        ? buildEditTarget(dialect, schema, table.name, set.columns, columns, indexes, sql)
        : { block: 'query' }
  }

  async function saveEdits(statements: string[]) {
    const n = await applyEdits(tab, statements)
    toast.add({
      title: t('grid.saved', { n: n.toLocaleString(locale.value) }, n),
      color: 'success',
      icon: 'i-lucide-check',
    })
    const { source } = tabRun
    const st = currentSet.value?.statement
    // Not after the tab moved to another connection: running there would replace the tab's session.
    if (!source || !st || source.connectionId !== tab.connectionId || source.database !== tab.database) return
    run(tab, source.sql.slice(st.from, st.to), 0, (p) => p, source.params)
  }

  return { edit, sourceConnection, saveEdits }
}
