// Search of the schema tree: the loaded schemas, tables, columns, routines and objects matching it, and which nodes
// show open because of hits below them
import type { SchemaObjectKind } from '#core'
import type { SchemaState } from './schema'

export function useSchemaTreeSearch(
  s: ComputedRef<SchemaState>,
  expanded: Set<string>,
  schemaObjects: ComputedRef<SchemaObjectKind[]>,
) {
  const { keyOf } = useSchema()
  const search = ref<string>()
  const query = computed(() => search.value?.trim().toLowerCase() ?? '')
  const hit = (name: string) => name.toLowerCase().includes(query.value)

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
  const shownRoutines = (schema: string) =>
    query.value && !hit(schema) ? routineHits(schema) : s.value.routines[schema]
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

  return {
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
  }
}
