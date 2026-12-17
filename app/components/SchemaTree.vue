<!-- Schema tree of a connection (and database): schemas, tables with their columns, routines and schema objects,
     loaded as they are opened, with one context menu for all of them -->
<script setup lang="ts">
import type { ContextMenuItem } from '@nuxt/ui'
import type { CheckInfo, RoutineInfo, TableInfo } from '#core'

const props = defineProps<{ connectionId: string; database?: string }>()

const { driverOf, connectionOf } = useConnections()
const { state, keyOf, loadSchemas, loadTables, loadColumns, loadIndexes, loadRoutines, loadObjects } = useSchema()
const { openImport } = useImport()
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

const { selectTable, countRows, generateSql, showDdl, copy, saving, saveToDuckdb } = useSchemaTreeActions(schemaTarget)
const {
  search,
  shownSchemas,
  shownTables,
  shownColumns,
  shownRoutines,
  shownObjects,
  schemaOpen,
  tableOpen,
  routinesOpen,
  objectsOpen,
} = useSchemaTreeSearch(s, expanded, schemaObjects)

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

// Long lists of tables show SCHEMA_TREE_PAGE at a time, so a schema of thousands stays fast; the search finds any.
const pageLimits = reactive(new Map<string, number>())
const pageLimit = (schema: string) => pageLimits.get(schema) ?? SCHEMA_TREE_PAGE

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

/** Routine and object groups: their content is loaded with the schema. */
function toggleGroup(key: string) {
  toggle(key, () => {})
}

function refreshTable(schema: string, table: string) {
  loadColumns(schemaTarget.value, schema, table, true)
  loadIndexes(schemaTarget.value, schema, table, true)
  if (hasChecks.value) loadObjects(schemaTarget.value, 'checks', schema, table, true)
}

// For the quick open palette: same action as a double-click on the table.
defineExpose({ selectTable })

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
// Column statistics of a table or materialized view.
const stats = ref<{ schema: string; table: string }>()
// Truncate, rename or drop of a table or view, confirmed in a dialog.
const change = shallowRef<{ change: TableChange; schema: string; table: TableInfo }>()
const erOpen = defineDialog(
  () => !!er.value,
  () => (er.value = undefined),
)
const statsOpen = defineDialog(
  () => !!stats.value,
  () => (stats.value = undefined),
)
const changeOpen = defineDialog(
  () => !!change.value,
  () => (change.value = undefined),
)
// Guided tours (runMenuAction): the ER diagram of the first schema, as from its context menu.
defineMenuHandlers(() => ({
  'er-diagram': () => {
    const schema = shownSchemas.value?.[0]
    if (schema) openEr(schema.name)
  },
  // The statistics of the first table of the first schema.
  'table-stats': () => {
    const schema = shownSchemas.value?.[0]
    const table = schema && s.value.tables[schema.name]?.find((x) => x.kind === 'table')
    if (table) stats.value = { schema: schema.name, table: table.name }
  },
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
  const table = target.table
  const changes: TableChange[] = readOnly.value
    ? []
    : kind === 'table'
      ? ['truncate', 'rename', 'drop']
      : ['rename', 'drop']
  const statements: TableStatement[] =
    kind !== 'table' || readOnly.value ? ['select'] : ['select', 'insert', 'update', 'delete']
  return [
    [
      { label: t('schema.query'), icon: 'i-lucide-play', onSelect: () => selectTable(schema, name) },
      { label: t('schema.queryNewTab'), icon: 'i-lucide-square-plus', onSelect: () => selectTable(schema, name, true) },
      { label: t('schema.countRows'), icon: 'i-lucide-hash', onSelect: () => countRows(schema, name) },
      ...(kind === 'view'
        ? []
        : [
            {
              label: t('stats.open'),
              icon: 'i-lucide-chart-column',
              onSelect: () => (stats.value = { schema, table: name }),
            },
          ]),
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
    ...(changes.length
      ? [
          changes.map((c) => ({
            label: t(`schema.${c}`),
            icon: { truncate: 'i-lucide-eraser', rename: 'i-lucide-pencil', drop: 'i-lucide-trash-2' }[c],
            color: c === 'drop' ? ('error' as const) : undefined,
            onSelect: () => (change.value = { change: c, schema, table }),
          })),
        ]
      : []),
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
const searchInput = useTemplateRef<{ inputRef?: HTMLInputElement }>('searchInput')

const { macOS } = useKbd()
async function onKeydown(e: KeyboardEvent) {
  if (e.key.toLowerCase() !== 'f' || !(macOS.value ? e.metaKey : e.ctrlKey) || e.shiftKey || e.altKey) return
  e.preventDefault()
  search.value ??= ''
  await nextTick()
  searchInput.value?.inputRef?.focus()
  searchInput.value?.inputRef?.select()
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
    <UButton
      v-if="isMacFileAccessDenied(s.errors.schemas)"
      :label="t('schema.fileAccessSettings')"
      icon="i-lucide-settings"
      color="neutral"
      variant="outline"
      size="xs"
      class="mx-3 mb-1"
      @click="openMacFileAccessSettings"
    />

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
            <template v-for="table in shownTables(schema.name)?.slice(0, pageLimit(schema.name))" :key="table.name">
              <button
                class="flex w-full items-center gap-1 px-2 py-0.5 text-left hover:bg-elevated"
                :title="tableTitle(table)"
                :data-tour="`table-${table.name}`"
                :aria-expanded="tableOpen(schema.name, table.name)"
                @click="toggleTable(schema.name, table.name)"
                @dblclick="selectTable(schema.name, table.name, true)"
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

              <SchemaTableDetails
                v-if="tableOpen(schema.name, table.name)"
                :table="table"
                :columns="shownColumns(schema.name, table.name)"
                :indexes="s.indexes[keyOf(schema.name, table.name)]"
                :checks="s.objects[keyOf(schema.name, table.name, 'checks')] as CheckInfo[] | undefined"
                :errors="{
                  columns: s.errors[keyOf(schema.name, table.name)],
                  indexes: s.errors[keyOf(schema.name, table.name, 'indexes')],
                  checks: s.errors[keyOf(schema.name, table.name, 'checks')],
                }"
              />
            </template>
            <button
              v-if="(shownTables(schema.name)?.length ?? 0) > pageLimit(schema.name)"
              class="flex w-full items-center gap-1 px-2 py-0.5 text-left text-xs text-muted hover:bg-elevated"
              @click="pageLimits.set(schema.name, pageLimit(schema.name) + SCHEMA_TREE_PAGE)"
            >
              <span class="size-3.5 shrink-0" />
              <UIcon name="i-lucide-ellipsis" class="size-4 shrink-0" />
              {{
                t('schema.showMore', {
                  shown: pageLimit(schema.name).toLocaleString(locale),
                  total: shownTables(schema.name)!.length.toLocaleString(locale),
                })
              }}
            </button>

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
      v-model:open="erOpen"
      :connection-id="connectionId"
      :database="database"
      :scope="er"
    />
    <LazyTableStatsModal
      v-if="stats"
      v-model:open="statsOpen"
      :connection-id="connectionId"
      :database="database"
      v-bind="stats"
    />
    <LazySchemaChangeModal v-if="change" v-model:open="changeOpen" :target="schemaTarget" v-bind="change" />
  </div>
</template>
