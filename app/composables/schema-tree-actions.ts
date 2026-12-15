// Actions of the schema tree's context menu: queries and statement templates opened in tabs, DDL, truncating,
// renaming and dropping, copying names, saving a files connection as a DuckDB file
import type { TableInfo } from '#core'
import type { SchemaTarget } from './schema'

export type TableStatement = 'select' | 'insert' | 'update' | 'delete'
export type TableChange = 'truncate' | 'rename' | 'drop'

export function useSchemaTreeActions(target: ComputedRef<SchemaTarget>) {
  const { driverOf, connectionOf, openDatabaseFile } = useConnections()
  const { state, keyOf, loadTables, loadColumns, loadDdl } = useSchema()
  const { tabs, activeTabId, addTab } = useTabs()
  const { run } = useExecution()
  const { settings } = useSettings()
  const toast = useToast()
  const { t } = useI18n()

  const driver = computed(() => driverOf(target.value.connectionId))
  const q = (name: string) => quoteIdent(sqlDialect(driver.value!.dialect), name)

  async function columnsOf(schema: string, table: string) {
    const key = keyOf(schema, table)
    if (!state(target.value).columns[key]) await loadColumns(target.value, schema, table)
    return state(target.value).columns[key]
  }

  async function format(sql: string) {
    const { formatSql } = await import('~/utils/sql-format')
    return formatSql(sql, sqlDialect(driver.value!.dialect), settings.value.sqlFormat)
  }

  /** Opens `sql` in a new tab of this connection and runs it if `execute` is set. */
  function openTab(title: string, sql: string, execute = false) {
    const tab = addTab(target.value.connectionId, target.value.database)
    tab.sql = sql
    tab.title = title
    if (execute) run(tab, sql)
  }

  /**
   * Appends a SELECT of all columns to the active tab (or a new one) and runs it with the tab's row limit.
   * `newTab`: always in a new tab instead.
   */
  async function selectTable(schema: string, table: string, newTab = false) {
    const cols = await columnsOf(schema, table)
    if (!cols || !driver.value) return
    const sql = await format(`select ${cols.map((c) => q(c.name)).join(', ')} from ${q(schema)}.${q(table)};`)
    if (newTab) return openTab(table, sql, true)
    const { connectionId, database } = target.value
    let tab = tabs.value.find((t) => t.id === activeTabId.value)
    if (!tab || tab.connectionId !== connectionId || tab.database !== database || tab.running || tab.exporting)
      tab = addTab(connectionId, database)
    const prev = tab.sql
    tab.sql = !prev.trim() ? sql : `${prev}${prev.trimEnd().endsWith(';') ? '' : ';'}\n\n${sql}`
    run(tab, sql, tab.sql.length - sql.length)
  }

  async function countRows(schema: string, table: string) {
    openTab(table, await format(`select count(*) from ${q(schema)}.${q(table)};`), true)
  }

  /** Opens a statement template for the table in a new tab, without running it. */
  async function generateSql(schema: string, table: string, statement: TableStatement) {
    const cols = await columnsOf(schema, table)
    if (!cols || !driver.value) return
    const { dialect } = driver.value
    const name = `${q(schema)}.${q(table)}`
    const list = cols.map((c) => q(c.name)).join(', ')
    const d = sqlDialects[sqlDialect(dialect)]
    // The dialect's positional parameters, as placeholders to fill in.
    let n = 0
    const param = () => d.param(++n)
    const pk = cols.filter((c) => c.primaryKey)
    // Without a primary key the row is identified by all columns; a table of only key columns updates them.
    const set = () =>
      (pk.length < cols.length ? cols.filter((c) => !c.primaryKey) : cols)
        .map((c) => `${q(c.name)} = ${param()}`)
        .join(', ')
    const where = () => (pk.length ? pk : cols).map((c) => `${q(c.name)} = ${param()}`).join(' and ')
    const sql = {
      select: () => d.selectFirst(list, name, 100),
      insert: () => `insert into ${name} (${list}) values (${cols.map(param).join(', ')});`,
      update: () => `update ${name} set ${set()} where ${where()};`,
      delete: () => `delete from ${name} where ${where()};`,
    }[statement]()
    openTab(table, await format(sql))
  }

  async function showDdl(schema: string, name: string, object: 'table' | 'view' | 'routine') {
    try {
      openTab(`${name} (DDL)`, await loadDdl(target.value, schema, name, object))
    } catch (e) {
      toast.add({
        title: t('schema.ddlUnavailable'),
        description: errorMessage(e),
        color: 'error',
        icon: 'i-lucide-circle-alert',
      })
    }
  }

  /** Statement of a change to a table or view; `newName` for renames. */
  function changeSql(change: TableChange, schema: string, table: TableInfo, newName = '') {
    const d = sqlDialects[sqlDialect(driver.value!.dialect)]
    const name = `${q(schema)}.${q(table.name)}`
    if (change === 'truncate') return `${d.truncate(name)};`
    if (change === 'drop') return `${d.drop(name, table.kind)};`
    return `${d.rename(schema, table.name, newName, table.kind)};`
  }

  /** Runs a confirmed change in a session of its own, closed afterwards, and reloads the schema's tables. */
  async function runChange(schema: string, sql: string) {
    const id = crypto.randomUUID()
    const { connectionId, database } = target.value
    try {
      await api(`/api/tabs/${id}/execute`, {
        method: 'POST',
        body: { connectionId, database, sql, rowLimit: 1 },
        timeout: false,
      })
    } finally {
      await api(`/api/tabs/${id}`, { method: 'DELETE' }).catch(() => {})
    }
    await loadTables(target.value, schema, true)
  }

  const copy = (text: string) => navigator.clipboard.writeText(text)

  // Files connections: their tables and views, saved as tables of a DuckDB file.
  const saving = ref(false)
  const openSaved = (path: string) =>
    openDatabaseFile(path, 'duckdb').catch((e) =>
      toast.add({
        title: t('app.openFailed'),
        description: errorMessage(e),
        color: 'error',
        icon: 'i-lucide-circle-alert',
      }),
    )
  async function saveToDuckdb() {
    if (saving.value) return
    const { connectionId } = target.value
    // Set before the dialog, so a second click does not open another one.
    saving.value = true
    try {
      const name = `${connectionOf(connectionId)?.name ?? 'files'}.duckdb`
      const path = await fileDialog('save', t('files.saveToDuckdb'), name)
      if (!path) return
      const { tables } = await api<{ tables: number }>(`/api/connections/${connectionId}/save-duckdb`, {
        method: 'POST',
        timeout: false,
        body: { path },
      })
      toast.add({
        title: t('files.saved', { n: tables }),
        description: path,
        icon: 'i-lucide-check',
        actions: [{ label: t('files.openSaved'), onClick: () => openSaved(path) }],
      })
    } catch (e) {
      toast.add({
        title: t('files.saveFailed'),
        description: errorMessage(e),
        color: 'error',
        icon: 'i-lucide-circle-alert',
      })
    } finally {
      saving.value = false
    }
  }

  return {
    selectTable,
    countRows,
    generateSql,
    showDdl,
    changeSql,
    runChange,
    openTab,
    copy,
    saving,
    saveToDuckdb,
  }
}
