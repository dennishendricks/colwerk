<script setup lang="ts">
import type { ContextMenuItem } from '@nuxt/ui'
import type {
  CheckInfo,
  ColumnInfo,
  RoutineInfo,
  SchemaObjectKind,
  SequenceInfo,
  TableInfo,
  TriggerInfo,
  TypeInfo,
} from '#core'

const props = defineProps<{ connectionId: string; database?: string }>()

const { driverOf, connectionOf, openDatabaseFile } = useConnections()
const { state, keyOf, loadSchemas, loadTables, loadColumns, loadIndexes, loadRoutines, loadObjects, loadDdl } =
  useSchema()
const { tabs, activeTabId, addTab } = useTabs()
const { run } = useExecution()
const { openImport } = useImport()
const { settings } = useSettings()
const toast = useToast()
const { t, locale } = useI18n()

// Read-only connections refuse the others.
const readOnly = computed(() => connectionOf(props.connectionId)?.readOnly)

const schemaTarget = computed(() => ({ connectionId: props.connectionId, database: props.database }))
const s = computed(() => state(schemaTarget.value))
const driver = computed(() => driverOf(props.connectionId))
const expanded = reactive(new Set<string>())
// Groups below a schema the engine lists; checks are listed below a table.
const schemaObjects = computed(() => driver.value?.capabilities.schemaObjects.filter((k) => k !== 'checks') ?? [])
const hasChecks = computed(() => !!driver.value?.capabilities.schemaObjects.includes('checks'))

// Without a schema level (MySQL/MariaDB) and a single database, the tables are shown directly.
const flatSchema = computed(() => {
  const schemas = s.value.schemas ?? []
  return !driver.value?.capabilities.supportsSchemas && schemas.length === 1 ? schemas[0]!.name : undefined
})

watch(
  schemaTarget,
  (t) => {
    if (!state(t).schemas) loadSchemas(t)
  },
  { immediate: true },
)

watch(
  flatSchema,
  (schema) => {
    if (schema) loadSchema(schema)
  },
  { immediate: true },
)

function toggle(key: string, load: () => void) {
  if (expanded.has(key)) return expanded.delete(key)
  expanded.add(key)
  load()
}

function loadSchema(schema: string) {
  if (!s.value.tables[schema]) loadTables(schemaTarget.value, schema)
  if (!s.value.routines[schema]) loadRoutines(schemaTarget.value, schema)
  for (const kind of schemaObjects.value) {
    if (!s.value.objects[keyOf(schema, undefined, kind)]) loadObjects(schemaTarget.value, kind, schema)
  }
}

function toggleSchema(schema: string) {
  toggle(keyOf(schema), () => loadSchema(schema))
}

function toggleTable(schema: string, table: string) {
  toggle(keyOf(schema, table), () => {
    if (!s.value.columns[keyOf(schema, table)]) loadColumns(schemaTarget.value, schema, table)
    if (!s.value.indexes[keyOf(schema, table)]) loadIndexes(schemaTarget.value, schema, table)
    if (hasChecks.value && !s.value.objects[keyOf(schema, table, 'checks')]) {
      loadObjects(schemaTarget.value, 'checks', schema, table)
    }
  })
}

/** Index and routine groups: their content is loaded with the parent. */
function toggleGroup(key: string) {
  toggle(key, () => {})
}

function refreshTable(schema: string, table: string) {
  loadColumns(schemaTarget.value, schema, table, true)
  loadIndexes(schemaTarget.value, schema, table, true)
  if (hasChecks.value) loadObjects(schemaTarget.value, 'checks', schema, table, true)
}

const q = (name: string) => quoteIdent(sqlDialect(driver.value!.dialect), name)

async function columnsOf(schema: string, table: string) {
  const key = keyOf(schema, table)
  if (!s.value.columns[key]) await loadColumns(schemaTarget.value, schema, table)
  return s.value.columns[key]
}

async function format(sql: string) {
  const { formatSql } = await import('~/utils/sql-format')
  return formatSql(sql, sqlDialect(driver.value!.dialect), settings.value.sqlFormat)
}

/** Opens `sql` in a new tab of this connection and runs it if `execute` is set. */
function openTab(title: string, sql: string, execute = false) {
  const tab = addTab(props.connectionId, props.database)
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
  let tab = tabs.value.find((t) => t.id === activeTabId.value)
  if (
    !tab ||
    tab.connectionId !== props.connectionId ||
    tab.database !== props.database ||
    tab.running ||
    tab.exporting
  )
    tab = addTab(props.connectionId, props.database)
  const prev = tab.sql
  tab.sql = !prev.trim() ? sql : `${prev}${prev.trimEnd().endsWith(';') ? '' : ';'}\n\n${sql}`
  run(tab, sql, tab.sql.length - sql.length)
}

// For the quick open palette: same action as a double-click on the table.
defineExpose({ selectTable })

async function countRows(schema: string, table: string) {
  openTab(table, await format(`select count(*) from ${q(schema)}.${q(table)};`), true)
}

type Statement = 'select' | 'insert' | 'update' | 'delete'

/** Opens a statement template for the table in a new tab, without running it. */
async function generateSql(schema: string, table: string, statement: Statement) {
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
    openTab(`${name} (DDL)`, await loadDdl(schemaTarget.value, schema, name, object))
  } catch (e) {
    toast.add({
      title: t('schema.ddlUnavailable'),
      description: errorMessage(e),
      color: 'error',
      icon: 'i-lucide-circle-alert',
    })
  }
}

const copy = (text: string) => navigator.clipboard.writeText(text)

// Files connections: their tables and views, saved as tables of a DuckDB file.
const saving = ref(false)
async function saveToDuckdb() {
  try {
    const name = `${connectionOf(props.connectionId)?.name ?? 'files'}.duckdb`
    const path = await fileDialog('save', t('files.saveToDuckdb'), name)
    if (!path) return
    saving.value = true
    const { tables } = await api<{ tables: number }>(`/api/connections/${props.connectionId}/save-duckdb`, {
      method: 'POST',
      body: { path },
    })
    toast.add({
      title: t('files.saved', { n: tables }),
      description: path,
      icon: 'i-lucide-check',
      actions: [{ label: t('files.openSaved'), onClick: () => void openDatabaseFile(path, 'duckdb') }],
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

// One context menu for the whole tree; the row right-clicked sets its target.
const menuTarget = shallowRef<
  | { schema: string; table: TableInfo }
  | { schema: string; routine: RoutineInfo }
  | { schema: string; object: string }
  | { schema: string }
>()

// ER diagram of a schema, or of a table and its neighbors.
const er = ref<{ schema: string; table?: string }>()
const openEr = (schema: string, table?: string) => (er.value = { schema, table })
// Guided tours (runMenuAction): the ER diagram of the first schema, as from its context menu.
defineMenuHandlers(() => ({
  'er-diagram': () => {
    const schema = shownSchemas.value?.[0]
    if (schema) openEr(schema.name)
  },
  'close-dialogs': () => (er.value = undefined),
}))

const menuItems = computed((): ContextMenuItem[][] => {
  const target = menuTarget.value
  if (!target) return []
  const { schema } = target
  if ('object' in target) {
    return [[{ label: t('schema.copyName'), icon: 'i-lucide-copy', onSelect: () => copy(target.object) }]]
  }
  if (!('table' in target) && !('routine' in target)) {
    return [
      [
        { label: t('er.open'), icon: 'i-lucide-network', onSelect: () => openEr(schema) },
        { label: t('schema.copyName'), icon: 'i-lucide-copy', onSelect: () => copy(schema) },
      ],
    ]
  }
  if ('routine' in target) {
    const { name } = target.routine
    return [
      [
        { label: t('schema.showDdl'), icon: 'i-lucide-file-code', onSelect: () => showDdl(schema, name, 'routine') },
        { label: t('schema.copyName'), icon: 'i-lucide-copy', onSelect: () => copy(name) },
      ],
    ]
  }
  const { name, kind } = target.table
  const statements: Statement[] =
    kind !== 'table' || readOnly.value ? ['select'] : ['select', 'insert', 'update', 'delete']
  return [
    [
      { label: t('schema.query'), icon: 'i-lucide-play', onSelect: () => selectTable(schema, name) },
      { label: t('schema.queryNewTab'), icon: 'i-lucide-square-plus', onSelect: () => selectTable(schema, name, true) },
      { label: t('schema.countRows'), icon: 'i-lucide-hash', onSelect: () => countRows(schema, name) },
    ],
    [
      {
        label: t('schema.generateSql'),
        icon: 'i-lucide-code',
        children: statements.map((st) => ({ label: st.toUpperCase(), onSelect: () => generateSql(schema, name, st) })),
      },
      {
        label: t('schema.showDdl'),
        icon: 'i-lucide-file-code',
        onSelect: () => showDdl(schema, name, kind === 'table' ? 'table' : 'view'),
      },
    ],
    [
      ...(kind === 'table'
        ? [
            {
              label: t('dataImport.importInto'),
              icon: 'i-lucide-import',
              onSelect: () =>
                openImport({
                  target: { connectionId: props.connectionId, database: props.database, schema, table: name },
                }),
            },
          ]
        : []),
      {
        label: t('dataImport.copyTo'),
        icon: 'i-lucide-copy-plus',
        onSelect: () =>
          openImport({
            source: {
              kind: 'table',
              connectionId: props.connectionId,
              database: props.database,
              schema,
              table: name,
            },
          }),
      },
      { label: t('er.open'), icon: 'i-lucide-network', onSelect: () => openEr(schema, name) },
      ...(flatSchema.value
        ? [{ label: t('er.openSchema'), icon: 'i-lucide-network', onSelect: () => openEr(schema) }]
        : []),
    ],
    [
      { label: t('schema.copyName'), icon: 'i-lucide-copy', onSelect: () => copy(name) },
      { label: t('schema.copyQualifiedName'), icon: 'i-lucide-copy', onSelect: () => copy(`${schema}.${name}`) },
    ],
    [{ label: t('common.reload'), icon: 'i-lucide-refresh-cw', onSelect: () => refreshTable(schema, name) }],
  ]
})

// Right-clicks outside a table, view or routine open neither this menu nor the browser's.
function onContextmenu(e: MouseEvent) {
  if (!menuTarget.value) e.preventDefault()
}

function refresh() {
  expanded.clear()
  loadSchemas(schemaTarget.value, true)
}

// ⌘F with focus in the tree opens the search. It only covers what is loaded: the tables of opened
// schemas and the columns of opened tables. Nodes with hits below them show open while searching.
const search = ref<string>()
const searchInput = useTemplateRef<{ inputRef?: HTMLInputElement }>('searchInput')
const query = computed(() => search.value?.trim().toLowerCase() ?? '')
const hit = (name: string) => name.toLowerCase().includes(query.value)

const { macOS } = useKbd()
async function onKeydown(e: KeyboardEvent) {
  if (e.key.toLowerCase() !== 'f' || !(macOS.value ? e.metaKey : e.ctrlKey) || e.shiftKey || e.altKey) return
  e.preventDefault()
  search.value ??= ''
  await nextTick()
  searchInput.value?.inputRef?.focus()
  searchInput.value?.inputRef?.select()
}

const columnHits = (schema: string, table: string) =>
  s.value.columns[keyOf(schema, table)]?.filter((c) => hit(c.name)) ?? []
const tableHits = (schema: string) =>
  s.value.tables[schema]?.filter((t) => hit(t.name) || columnHits(schema, t.name).length) ?? []
const routineHits = (schema: string) => s.value.routines[schema]?.filter((r) => hit(r.name)) ?? []
const objectHits = (schema: string, kind: SchemaObjectKind) =>
  s.value.objects[keyOf(schema, undefined, kind)]?.filter((o) => hit(o.name)) ?? []

// A hit on a node itself shows all of its children.
const shownColumns = (schema: string, table: string) =>
  query.value && !hit(schema) && !hit(table) ? columnHits(schema, table) : s.value.columns[keyOf(schema, table)]
const shownTables = (schema: string) => (query.value && !hit(schema) ? tableHits(schema) : s.value.tables[schema])
const shownRoutines = (schema: string) => (query.value && !hit(schema) ? routineHits(schema) : s.value.routines[schema])
const shownObjects = (schema: string, kind: SchemaObjectKind) =>
  query.value && !hit(schema) ? objectHits(schema, kind) : s.value.objects[keyOf(schema, undefined, kind)]

const schemaHasHits = (schema: string) =>
  !!tableHits(schema).length ||
  !!routineHits(schema).length ||
  schemaObjects.value.some((k) => objectHits(schema, k).length)
const shownSchemas = computed(() =>
  query.value ? s.value.schemas?.filter((x) => hit(x.name) || schemaHasHits(x.name)) : s.value.schemas,
)
const schemaOpen = (schema: string) => expanded.has(keyOf(schema)) || (!!query.value && schemaHasHits(schema))
const tableOpen = (schema: string, table: string) =>
  expanded.has(keyOf(schema, table)) || (!!query.value && !!columnHits(schema, table).length)
const routinesOpen = (schema: string) =>
  expanded.has(keyOf(schema, undefined, 'routines')) || (!!query.value && !!routineHits(schema).length)
const objectsOpen = (schema: string, kind: SchemaObjectKind) =>
  expanded.has(keyOf(schema, undefined, kind)) || (!!query.value && !!objectHits(schema, kind).length)

const OBJECT_ICONS: Record<SchemaObjectKind, string> = {
  sequences: 'i-lucide-arrow-down-0-1',
  triggers: 'i-lucide-zap',
  types: 'i-lucide-shapes',
  checks: 'i-lucide-shield-check',
}
const tableIcon = (table: TableInfo) =>
  ({ table: 'i-lucide-table-2', view: 'i-lucide-eye', 'materialized view': 'i-lucide-scan-eye' })[table.kind]

/** Second column of a sequence, trigger, type or check: what it does or holds. */
function objectDetail(o: SequenceInfo | TriggerInfo | TypeInfo | CheckInfo) {
  if ('expression' in o) return o.expression
  if ('event' in o) return `${o.table} · ${o.event}`
  if ('labels' in o) return o.labels?.join(', ') ?? o.definition ?? ''
  return ''
}

const rowCount = computed(() => new Intl.NumberFormat(locale.value, { notation: 'compact', maximumFractionDigits: 1 }))

function tableTitle(table: TableInfo) {
  return [
    table.kind === 'materialized view' && t('schema.materializedView'),
    table.comment,
    table.rowEstimate !== null && t('schema.rowEstimate', { n: table.rowEstimate.toLocaleString(locale.value) }),
    table.partitioning && t('schema.partitioning', { value: table.partitioning }),
    table.clustering && t('schema.clustering', { value: table.clustering }),
    t('schema.doubleClick'),
  ]
    .filter(Boolean)
    .join('\n')
}

function fkTitle(c: ColumnInfo) {
  return c.references ? `${c.references.schema}.${c.references.table}.${c.references.column}` : ''
}
</script>

<template>
  <!-- Focusable so that a click into the tree moves the focus here and ⌘F reaches the handler. -->
  <div class="text-sm outline-none" tabindex="-1" @keydown="onKeydown">
    <div class="flex items-center justify-between px-3 py-1">
      <span class="text-xs font-medium uppercase text-muted">{{ t('schema.title') }}</span>
      <span class="flex items-center">
        <UButton
          icon="i-lucide-import"
          data-tour="import-data"
          size="xs"
          variant="ghost"
          color="neutral"
          :title="t('dataImport.title')"
          :aria-label="t('dataImport.title')"
          @click="openImport({ target: { connectionId, database } })"
        />
        <UButton
          v-if="driver?.capabilities.saveToDuckdb"
          icon="i-lucide-hard-drive-download"
          size="xs"
          variant="ghost"
          color="neutral"
          :loading="saving"
          :title="t('files.saveToDuckdb')"
          :aria-label="t('files.saveToDuckdb')"
          @click="saveToDuckdb"
        />
        <UButton
          icon="i-lucide-refresh-cw"
          size="xs"
          variant="ghost"
          color="neutral"
          :loading="s.loading.schemas"
          :title="t('common.reload')"
          :aria-label="t('common.reload')"
          @click="refresh"
        />
      </span>
    </div>
    <UInput
      v-if="search !== undefined"
      ref="searchInput"
      v-model="search"
      :placeholder="t('schema.search')"
      :aria-label="t('schema.search')"
      icon="i-lucide-search"
      size="xs"
      class="w-full px-2 pb-1"
      @keydown.escape="search = undefined"
    >
      <template #trailing>
        <UButton
          icon="i-lucide-x"
          color="neutral"
          variant="link"
          size="xs"
          class="-me-1"
          :title="t('schema.closeSearch')"
          :aria-label="t('schema.closeSearch')"
          @click="search = undefined"
        />
      </template>
    </UInput>
    <p v-if="s.errors.schemas" class="px-3 py-1 text-xs text-error">{{ s.errors.schemas }}</p>

    <UContextMenu :items="menuItems">
      <div @contextmenu.capture="menuTarget = undefined" @contextmenu="onContextmenu">
        <template v-for="schema in shownSchemas" :key="schema.name">
          <button
            v-if="!flatSchema"
            class="flex w-full items-center gap-1 px-2 py-0.5 text-left hover:bg-elevated"
            :data-tour="`schema-${schema.name}`"
            :aria-expanded="schemaOpen(schema.name)"
            @click="toggleSchema(schema.name)"
            @contextmenu="menuTarget = { schema: schema.name }"
          >
            <UIcon
              name="i-lucide-chevron-right"
              class="motion-chevron size-3.5 shrink-0 text-dimmed"
              :class="schemaOpen(schema.name) ? 'rotate-90' : ''"
            />
            <UIcon name="i-lucide-folder" class="size-4 shrink-0 text-muted" />
            <span class="truncate">{{ schema.name }}</span>
            <UIcon
              v-if="s.loading[keyOf(schema.name)]"
              name="i-lucide-loader-circle"
              class="size-3.5 animate-spin text-dimmed"
            />
          </button>

          <div v-if="flatSchema || schemaOpen(schema.name)" :class="flatSchema ? '' : 'motion-expand pl-4'">
            <p v-if="s.errors[keyOf(schema.name)]" class="px-3 py-1 text-xs text-error">
              {{ s.errors[keyOf(schema.name)] }}
            </p>
            <template v-for="table in shownTables(schema.name)" :key="table.name">
              <button
                class="flex w-full items-center gap-1 px-2 py-0.5 text-left hover:bg-elevated"
                :title="tableTitle(table)"
                :data-tour="`table-${table.name}`"
                :aria-expanded="tableOpen(schema.name, table.name)"
                @click="toggleTable(schema.name, table.name)"
                @dblclick="selectTable(schema.name, table.name)"
                @contextmenu="menuTarget = { schema: schema.name, table }"
              >
                <UIcon
                  name="i-lucide-chevron-right"
                  class="motion-chevron size-3.5 shrink-0 text-dimmed"
                  :class="tableOpen(schema.name, table.name) ? 'rotate-90' : ''"
                />
                <UIcon :name="tableIcon(table)" class="size-4 shrink-0 text-muted" />
                <span class="truncate">{{ table.name }}</span>
                <UIcon
                  v-if="s.loading[keyOf(schema.name, table.name)]"
                  name="i-lucide-loader-circle"
                  class="size-3.5 animate-spin text-dimmed"
                />
                <span class="ml-auto flex shrink-0 items-center gap-1 pl-1">
                  <UBadge v-if="table.partitioning" label="PART" size="sm" color="neutral" variant="subtle" />
                  <span v-if="table.rowEstimate !== null" class="text-xs tabular-nums text-dimmed">{{
                    rowCount.format(table.rowEstimate)
                  }}</span>
                </span>
              </button>

              <div
                v-if="tableOpen(schema.name, table.name)"
                class="motion-expand pl-9 pr-2"
                :data-tour="`columns-${table.name}`"
              >
                <p v-if="s.errors[keyOf(schema.name, table.name)]" class="py-1 text-xs text-error">
                  {{ s.errors[keyOf(schema.name, table.name)] }}
                </p>
                <p v-if="table.comment" class="py-0.5 text-xs italic text-muted">{{ table.comment }}</p>
                <div
                  v-for="col in shownColumns(schema.name, table.name)"
                  :key="col.name"
                  class="flex items-center gap-1.5 py-0.5 text-xs"
                >
                  <UIcon name="i-lucide-columns-3" class="size-3.5 shrink-0 text-dimmed" />
                  <span
                    class="max-w-[60%] shrink-0 truncate"
                    :class="col.primaryKey ? 'font-semibold' : ''"
                    :title="[col.name, col.comment].filter(Boolean).join('\n')"
                    >{{ col.name }}</span
                  >
                  <UIcon
                    v-if="col.comment"
                    name="i-lucide-message-square-text"
                    class="size-3 shrink-0 text-dimmed"
                    :title="col.comment"
                  />
                  <span class="min-w-0 truncate text-dimmed" :title="col.type"
                    >{{ col.type }}{{ col.nullable ? '' : ' not null' }}</span
                  >
                  <span class="ml-auto flex shrink-0 gap-1">
                    <UBadge v-if="col.primaryKey" label="PK" size="sm" color="warning" variant="subtle" />
                    <UBadge
                      v-if="col.references"
                      size="sm"
                      color="info"
                      variant="subtle"
                      :title="t('schema.foreignKey', { target: fkTitle(col) })"
                    >
                      FK → {{ col.references.table }}
                    </UBadge>
                    <UBadge
                      v-if="col.indexes.length"
                      label="IDX"
                      size="sm"
                      color="neutral"
                      variant="subtle"
                      :title="col.indexes.join(', ')"
                    />
                  </span>
                </div>
                <p v-if="s.errors[keyOf(schema.name, table.name, 'indexes')]" class="py-1 text-xs text-error">
                  {{ s.errors[keyOf(schema.name, table.name, 'indexes')] }}
                </p>
                <template v-if="s.indexes[keyOf(schema.name, table.name)]?.length">
                  <button
                    class="flex w-full items-center gap-1.5 py-0.5 text-left text-xs text-muted hover:bg-elevated"
                    @click="toggleGroup(keyOf(schema.name, table.name, 'indexes'))"
                  >
                    <UIcon
                      name="i-lucide-chevron-right"
                      class="motion-chevron size-3.5 shrink-0 text-dimmed"
                      :class="expanded.has(keyOf(schema.name, table.name, 'indexes')) ? 'rotate-90' : ''"
                    />
                    {{ t('schema.indexes', { n: s.indexes[keyOf(schema.name, table.name)]!.length }) }}
                  </button>
                  <div v-if="expanded.has(keyOf(schema.name, table.name, 'indexes'))" class="motion-expand pl-5">
                    <div
                      v-for="index in s.indexes[keyOf(schema.name, table.name)]"
                      :key="index.name"
                      class="flex items-center gap-1.5 py-0.5 text-xs"
                    >
                      <UIcon name="i-lucide-list-ordered" class="size-3.5 shrink-0 text-dimmed" />
                      <span class="max-w-[60%] shrink-0 truncate" :title="index.name">{{ index.name }}</span>
                      <span class="min-w-0 truncate text-dimmed" :title="index.columns.join(', ')">{{
                        index.columns.join(', ')
                      }}</span>
                      <span class="ml-auto flex shrink-0 gap-1">
                        <UBadge v-if="index.primary" label="PK" size="sm" color="warning" variant="subtle" />
                        <UBadge v-else-if="index.unique" label="UNIQUE" size="sm" color="neutral" variant="subtle" />
                      </span>
                    </div>
                  </div>
                </template>
                <p v-if="s.errors[keyOf(schema.name, table.name, 'checks')]" class="py-1 text-xs text-error">
                  {{ s.errors[keyOf(schema.name, table.name, 'checks')] }}
                </p>
                <template v-if="s.objects[keyOf(schema.name, table.name, 'checks')]?.length">
                  <button
                    class="flex w-full items-center gap-1.5 py-0.5 text-left text-xs text-muted hover:bg-elevated"
                    @click="toggleGroup(keyOf(schema.name, table.name, 'checks'))"
                  >
                    <UIcon
                      name="i-lucide-chevron-right"
                      class="motion-chevron size-3.5 shrink-0 text-dimmed"
                      :class="expanded.has(keyOf(schema.name, table.name, 'checks')) ? 'rotate-90' : ''"
                    />
                    {{ t('schema.checks', { n: s.objects[keyOf(schema.name, table.name, 'checks')]!.length }) }}
                  </button>
                  <div v-if="expanded.has(keyOf(schema.name, table.name, 'checks'))" class="motion-expand pl-5">
                    <div
                      v-for="check in s.objects[keyOf(schema.name, table.name, 'checks')]"
                      :key="check.name"
                      class="flex items-center gap-1.5 py-0.5 text-xs"
                    >
                      <UIcon :name="OBJECT_ICONS.checks" class="size-3.5 shrink-0 text-dimmed" />
                      <span class="max-w-[60%] shrink-0 truncate" :title="check.name">{{ check.name }}</span>
                      <span class="min-w-0 truncate text-dimmed" :title="objectDetail(check)">{{
                        objectDetail(check)
                      }}</span>
                    </div>
                  </div>
                </template>
              </div>
            </template>

            <p v-if="s.errors[keyOf(schema.name, undefined, 'routines')]" class="px-3 py-1 text-xs text-error">
              {{ s.errors[keyOf(schema.name, undefined, 'routines')] }}
            </p>
            <template v-if="shownRoutines(schema.name)?.length">
              <button
                class="flex w-full items-center gap-1 px-2 py-0.5 text-left hover:bg-elevated"
                @click="toggleGroup(keyOf(schema.name, undefined, 'routines'))"
              >
                <UIcon
                  name="i-lucide-chevron-right"
                  class="motion-chevron size-3.5 shrink-0 text-dimmed"
                  :class="routinesOpen(schema.name) ? 'rotate-90' : ''"
                />
                <UIcon name="i-lucide-square-function" class="size-4 shrink-0 text-muted" />
                <span class="truncate">{{ t('schema.functions', { n: shownRoutines(schema.name)!.length }) }}</span>
              </button>
              <div v-if="routinesOpen(schema.name)" class="motion-expand pl-4">
                <div
                  v-for="routine in shownRoutines(schema.name)"
                  :key="`${routine.kind}:${routine.name}`"
                  class="flex items-center gap-1 px-2 py-0.5 hover:bg-elevated"
                  :title="routine.kind === 'procedure' ? t('schema.procedure') : t('schema.function')"
                  @contextmenu="menuTarget = { schema: schema.name, routine }"
                >
                  <span class="size-3.5 shrink-0" />
                  <UIcon
                    :name="routine.kind === 'procedure' ? 'i-lucide-cog' : 'i-lucide-square-function'"
                    class="size-4 shrink-0 text-muted"
                  />
                  <span class="truncate">{{ routine.name }}</span>
                </div>
              </div>
            </template>

            <template v-for="kind in schemaObjects" :key="kind">
              <p v-if="s.errors[keyOf(schema.name, undefined, kind)]" class="px-3 py-1 text-xs text-error">
                {{ s.errors[keyOf(schema.name, undefined, kind)] }}
              </p>
              <template v-if="shownObjects(schema.name, kind)?.length">
                <button
                  class="flex w-full items-center gap-1 px-2 py-0.5 text-left hover:bg-elevated"
                  @click="toggleGroup(keyOf(schema.name, undefined, kind))"
                >
                  <UIcon
                    name="i-lucide-chevron-right"
                    class="motion-chevron size-3.5 shrink-0 text-dimmed"
                    :class="objectsOpen(schema.name, kind) ? 'rotate-90' : ''"
                  />
                  <UIcon :name="OBJECT_ICONS[kind]" class="size-4 shrink-0 text-muted" />
                  <span class="truncate">{{
                    t(`schema.${kind}`, { n: shownObjects(schema.name, kind)!.length })
                  }}</span>
                </button>
                <div v-if="objectsOpen(schema.name, kind)" class="motion-expand pl-4">
                  <div
                    v-for="o in shownObjects(schema.name, kind)"
                    :key="JSON.stringify(o)"
                    class="flex items-center gap-1.5 px-2 py-0.5 text-xs hover:bg-elevated"
                    @contextmenu="menuTarget = { schema: schema.name, object: o.name }"
                  >
                    <span class="size-3.5 shrink-0" />
                    <span class="max-w-[60%] shrink-0 truncate" :title="o.name">{{ o.name }}</span>
                    <span class="min-w-0 truncate text-dimmed" :title="objectDetail(o)">{{ objectDetail(o) }}</span>
                  </div>
                </div>
              </template>
            </template>
          </div>
        </template>
      </div>
    </UContextMenu>

    <LazyErDiagramModal
      v-if="er"
      :open="!!er"
      :connection-id="connectionId"
      :database="database"
      :scope="er"
      @update:open="(v: boolean) => !v && (er = undefined)"
    />
  </div>
</template>
