// Introspection: the requests a session answers about databases, schemas, tables and other objects, and their results
import { type SchemaObjectKind, schemaObjectKinds } from './engine.ts'

export interface DatabaseInfo {
  name: string
}

export interface SchemaInfo {
  name: string
}

export interface TableInfo {
  schema: string
  name: string
  kind: 'table' | 'view' | 'materialized view'
  /** Row count from the catalog statistics; null for views or when the statistics are missing. */
  rowEstimate: number | null
  comment: string | null
  /** Partitioning definition (e.g. `RANGE (placed_at)`), null if not partitioned. */
  partitioning: string | null
  /** Index the rows are physically ordered by, null if none. */
  clustering: string | null
}

export interface ColumnInfo {
  name: string
  type: string
  nullable: boolean
  primaryKey: boolean
  /** Set when the column is part of a foreign key. */
  references?: { schema: string; table: string; column: string }
  /** Names of indexes the column participates in (excluding the primary key). */
  indexes: string[]
  comment: string | null
}

export interface IndexInfo {
  name: string
  /** Key columns in index order (expressions of expression indexes where the database reports them). */
  columns: string[]
  unique: boolean
  primary: boolean
}

/** A foreign key; `columns[i]` references `refColumns[i]`. */
export interface ForeignKeyInfo {
  /** Constraint name; empty when the database does not name it (SQLite). */
  name: string
  schema: string
  table: string
  columns: string[]
  refSchema: string
  refTable: string
  refColumns: string[]
}

export interface RoutineInfo {
  name: string
  kind: 'function' | 'procedure'
}

export interface SequenceInfo {
  name: string
}

export interface TriggerInfo {
  name: string
  table: string
  /** Timing and events, e.g. `BEFORE INSERT OR UPDATE`. */
  event: string
}

/** A user-defined type: an enum with its labels, or another type (domain, composite, alias) with a short definition. */
export interface TypeInfo {
  name: string
  /** Labels of an enum in order; null for other types. */
  labels: string[] | null
  /** E.g. `domain integer`, `(x integer, y integer)`; null for enums. */
  definition: string | null
}

export interface CheckInfo {
  name: string
  expression: string
}

export type IntrospectRequest =
  /** Databases the login has access to. */
  | { kind: 'databases' }
  | { kind: 'schemas' }
  | { kind: 'tables'; schema: string }
  | { kind: 'columns'; schema: string; table: string }
  | { kind: 'indexes'; schema: string; table: string }
  | { kind: 'routines'; schema: string }
  /** Foreign keys of a schema (either side in it), or of one table (either side). */
  | { kind: 'foreignKeys'; schema: string; table?: string }
  /** Source of a table, view (also a materialized view) or routine (all overloads of the name); never cached. */
  | { kind: 'ddl'; schema: string; name: string; object: 'table' | 'view' | 'routine' }
  /** Requests of the engine's `schemaObjects`. Triggers of a schema, or of one table. */
  | { kind: 'sequences'; schema: string }
  | { kind: 'triggers'; schema: string; table?: string }
  | { kind: 'types'; schema: string }
  | { kind: 'checks'; schema: string; table: string }

/** A request of a `schemaObjects` kind; kinds a driver's catalog has no method for are answered with an empty list. */
export const isSchemaObjectRequest = (
  request: IntrospectRequest,
): request is Extract<IntrospectRequest, { kind: SchemaObjectKind }> =>
  (schemaObjectKinds as readonly string[]).includes(request.kind)

/**
 * The catalog of a driver session: one method per kind of `IntrospectRequest`, called through `introspect` of
 * core/engine/catalog.ts. Methods throw the database's errors as they are when the catalog has `wrap`.
 */
export interface Catalog {
  /** Databases the login has access to. */
  databases(): Promise<DatabaseInfo[]>
  schemas(): Promise<SchemaInfo[]>
  tables(schema: string): Promise<TableInfo[]>
  columns(schema: string, table: string): Promise<ColumnInfo[]>
  indexes(schema: string, table: string): Promise<IndexInfo[]>
  routines(schema: string): Promise<RoutineInfo[]>
  /** Foreign keys of a schema (either side in it), or of one table (either side). */
  foreignKeys(schema: string, table?: string): Promise<ForeignKeyInfo[]>
  /** Source of the object (see the `ddl` request); undefined if it does not exist. */
  ddl(schema: string, name: string, object: 'table' | 'view' | 'routine'): Promise<string | undefined>
  /** The engine's `schemaObjects`: a method for each kind the manifest lists, and none for the others. */
  sequences?(schema: string): Promise<SequenceInfo[]>
  /** Triggers of a schema, or of one table. */
  triggers?(schema: string, table?: string): Promise<TriggerInfo[]>
  types?(schema: string): Promise<TypeInfo[]>
  checks?(schema: string, table: string): Promise<CheckInfo[]>
  /** Turns an error the methods throw into the driver's error. */
  wrap?(error: unknown): Error
}

export type IntrospectResult<R extends IntrospectRequest> = R extends { kind: 'databases' }
  ? DatabaseInfo[]
  : R extends { kind: 'schemas' }
    ? SchemaInfo[]
    : R extends { kind: 'tables' }
      ? TableInfo[]
      : R extends { kind: 'columns' }
        ? ColumnInfo[]
        : R extends { kind: 'indexes' }
          ? IndexInfo[]
          : R extends { kind: 'routines' }
            ? RoutineInfo[]
            : R extends { kind: 'foreignKeys' }
              ? ForeignKeyInfo[]
              : R extends { kind: 'sequences' }
                ? SequenceInfo[]
                : R extends { kind: 'triggers' }
                  ? TriggerInfo[]
                  : R extends { kind: 'types' }
                    ? TypeInfo[]
                    : R extends { kind: 'checks' }
                      ? CheckInfo[]
                      : string
