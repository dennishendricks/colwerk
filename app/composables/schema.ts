// Schema tree state, loaded lazily per level and per connection and database
/* eslint-disable @typescript-eslint/no-dynamic-delete -- the reactive records below are keyed maps; deleting entries is intended. */
import type {
  CheckInfo,
  ColumnInfo,
  DatabaseInfo,
  ForeignKeyInfo,
  IndexInfo,
  IntrospectRequest,
  RoutineInfo,
  SchemaInfo,
  SchemaObjectKind,
  SequenceInfo,
  TableInfo,
  TriggerInfo,
  TypeInfo,
} from '#core'
import type { SchemaModel } from '~/utils/sql-scope'

// Schema tree: loaded lazily per level; the server caches, `refresh` bypasses both caches.

/** A connection, switched to `database` when set (otherwise its configured default database). */
export interface SchemaTarget {
  connectionId: string
  database?: string
}

export interface SchemaState {
  databases?: DatabaseInfo[]
  schemas?: SchemaInfo[]
  tables: Record<string, TableInfo[]>
  columns: Record<string, ColumnInfo[]>
  /** Keyed like `columns`. */
  indexes: Record<string, IndexInfo[]>
  routines: Record<string, RoutineInfo[]>
  /** Keyed like `columns` (one table), or by `keyOf(schema)` (a whole schema). */
  foreignKeys: Record<string, ForeignKeyInfo[]>
  /** The engine's `schemaObjects`, keyed by `keyOf(schema, table, kind)`. */
  objects: Record<string, (SequenceInfo | TriggerInfo | TypeInfo | CheckInfo)[]>
  loading: Record<string, boolean>
  errors: Record<string, string>
}

// Keyed by stateKey(). The loaded lists are kept raw (see introspect): only replaced, never changed in place, so deep
// reactivity would only cost time and memory on large schemas.
const schemaState = reactive<Record<string, SchemaState>>({})
const inflight = new Map<string, Promise<void>>()

const stateKey = (target: SchemaTarget) => JSON.stringify([target.connectionId, target.database ?? null])

/** Drops the loaded schemas of every database of a connection; loads in flight no longer count. */
export function forgetSchemas(connectionId: string) {
  for (const key of Object.keys(schemaState)) {
    if (JSON.parse(key)[0] === connectionId) delete schemaState[key]
  }
  for (const id of inflight.keys()) {
    if (JSON.parse(JSON.parse(id)[0])[0] === connectionId) inflight.delete(id)
  }
}

const DEFAULT_SCHEMAS = ['public', 'dbo', 'main']

// Tables whose columns and indexes stay loaded per connection and database; the ones loaded longest ago are dropped
// and loaded again when needed.
const CACHED_TABLES = 500

function remember<T>(cache: Record<string, T>, key: string, value: T) {
  delete cache[key]
  cache[key] = value
  for (const old of Object.keys(cache).slice(0, -CACHED_TABLES)) delete cache[old]
}

export function useSchema() {
  function state(target: SchemaTarget): SchemaState {
    return (schemaState[stateKey(target)] ??= {
      tables: {},
      columns: {},
      indexes: {},
      routines: {},
      foreignKeys: {},
      objects: {},
      loading: {},
      errors: {},
    })
  }

  // A second call while loading waits for the first one instead of loading again; a refresh loads anyway.
  // Only the latest load of a key (see forgetSchemas) changes the state.
  function introspect<T extends object>(
    target: SchemaTarget,
    key: string,
    request: IntrospectRequest,
    refresh: boolean,
    assign: (s: SchemaState, v: T) => void,
  ) {
    const id = JSON.stringify([stateKey(target), key])
    const running = inflight.get(id)
    if (running && !refresh) return running
    const s = state(target)
    s.loading[key] = true
    delete s.errors[key]
    const pending: Promise<void> = api(`/api/connections/${target.connectionId}/introspect`, {
      method: 'POST',
      body: { request, refresh, database: target.database },
    })
      .then(
        (v) => {
          if (inflight.get(id) === pending) assign(s, markRaw(v as T))
        },
        (e) => {
          if (inflight.get(id) === pending) s.errors[key] = errorMessage(e)
        },
      )
      .finally(() => {
        if (inflight.get(id) !== pending) return
        s.loading[key] = false
        inflight.delete(id)
      })
    inflight.set(id, pending)
    return pending
  }

  /** `group` keys the indexes of a table or the routines of a schema (loading state, expansion). */
  const keyOf = (schema: string, table?: string, group?: 'indexes' | 'routines' | 'foreignKeys' | SchemaObjectKind) =>
    JSON.stringify([schema, table ?? null, ...(group ? [group] : [])])

  /** Databases the login can switch to; listed through the connection's default database. */
  const loadDatabases = (connectionId: string, refresh = false) =>
    introspect<DatabaseInfo[]>(
      { connectionId },
      'databases',
      { kind: 'databases' },
      refresh,
      (s, v) => (s.databases = v),
    )

  const loadSchemas = (target: SchemaTarget, refresh = false) =>
    introspect<SchemaInfo[]>(target, 'schemas', { kind: 'schemas' }, refresh, (s, v) => {
      s.schemas = v
      if (refresh) {
        s.tables = {}
        s.columns = {}
        s.indexes = {}
        s.routines = {}
        s.foreignKeys = {}
        s.objects = {}
      }
    })

  const loadTables = (target: SchemaTarget, schema: string, refresh = false) =>
    introspect<TableInfo[]>(
      target,
      keyOf(schema),
      { kind: 'tables', schema },
      refresh,
      (s, v) => (s.tables[schema] = v),
    )

  const loadColumns = (target: SchemaTarget, schema: string, table: string, refresh = false) =>
    introspect<ColumnInfo[]>(target, keyOf(schema, table), { kind: 'columns', schema, table }, refresh, (s, v) =>
      remember(s.columns, keyOf(schema, table), v),
    )

  const loadIndexes = (target: SchemaTarget, schema: string, table: string, refresh = false) =>
    introspect<IndexInfo[]>(
      target,
      keyOf(schema, table, 'indexes'),
      { kind: 'indexes', schema, table },
      refresh,
      (s, v) => remember(s.indexes, keyOf(schema, table), v),
    )

  const loadRoutines = (target: SchemaTarget, schema: string, refresh = false) =>
    introspect<RoutineInfo[]>(
      target,
      keyOf(schema, undefined, 'routines'),
      { kind: 'routines', schema },
      refresh,
      (s, v) => (s.routines[schema] = v),
    )

  /** Foreign keys of a table (either side), or of the schema when `table` is not set. */
  const loadForeignKeys = (target: SchemaTarget, schema: string, table?: string, refresh = false) =>
    introspect<ForeignKeyInfo[]>(
      target,
      keyOf(schema, table, 'foreignKeys'),
      { kind: 'foreignKeys', schema, ...(table ? { table } : {}) },
      refresh,
      (s, v) => (s.foreignKeys[keyOf(schema, table)] = v),
    )

  /** Sequences, triggers or types of a schema, or the checks of a table (`table` set). */
  const loadObjects = (target: SchemaTarget, kind: SchemaObjectKind, schema: string, table?: string, refresh = false) =>
    introspect<SchemaState['objects'][string]>(
      target,
      keyOf(schema, table, kind),
      { kind, schema, table } as IntrospectRequest,
      refresh,
      (s, v) => (s.objects[keyOf(schema, table, kind)] = v),
    )

  /** Current definition of a table, view or routine (not cached). */
  const loadDdl = (target: SchemaTarget, schema: string, name: string, object: 'table' | 'view' | 'routine') =>
    api(`/api/connections/${target.connectionId}/introspect`, {
      method: 'POST',
      body: { request: { kind: 'ddl', schema, name, object }, database: target.database },
    }).then((r) => (r as { ddl: string }).ddl)

  /** Default schema for unqualified names in autocomplete. */
  function defaultSchema(target: SchemaTarget): string | undefined {
    const names = state(target).schemas?.map((s) => s.name) ?? []
    return names.length === 1 ? names[0] : DEFAULT_SCHEMAS.find((n) => names.includes(n))
  }

  /** Everything loaded so far, in the shape `@codemirror/lang-sql` expects: schema → table → columns. */
  function completionSchema(target: SchemaTarget): Record<string, Record<string, string[]>> {
    const s = state(target)
    // Schemas without loaded tables too, so their names are completed; completion loads their tables after `schema.`.
    const out: Record<string, Record<string, string[]>> = Object.fromEntries(s.schemas?.map((x) => [x.name, {}]) ?? [])
    for (const [schema, tables] of Object.entries(s.tables)) {
      out[schema] = Object.fromEntries(
        tables.map((t) => [t.name, s.columns[keyOf(schema, t.name)]?.map((c) => c.name) ?? []]),
      )
    }
    return out
  }

  /** What the editor's completion and linting know: loaded tables and columns, foreign keys and functions. */
  function schemaModel(target: SchemaTarget): SchemaModel {
    const s = state(target)
    const defSchema = defaultSchema(target)
    const keys = new Map<string, ForeignKeyInfo>()
    for (const fk of Object.values(s.foreignKeys).flat()) keys.set(JSON.stringify(fk), fk)
    return {
      defaultSchema: defSchema,
      tables: Object.fromEntries(
        Object.entries(s.tables).map(([schema, tables]) => [
          schema,
          Object.fromEntries(tables.map((t) => [t.name, s.columns[keyOf(schema, t.name)]?.map((c) => c.name) ?? null])),
        ]),
      ),
      foreignKeys: [...keys.values()],
      functions: (defSchema && s.routines[defSchema]?.filter((r) => r.kind === 'function').map((r) => r.name)) || [],
    }
  }

  return {
    state,
    keyOf,
    loadDatabases,
    loadSchemas,
    loadTables,
    loadColumns,
    loadIndexes,
    loadRoutines,
    loadForeignKeys,
    loadObjects,
    loadDdl,
    defaultSchema,
    completionSchema,
    schemaModel,
  }
}
