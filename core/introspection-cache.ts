// Introspection results of the workbench per connection and database, filled lazily and dropped from a request down
import { type IntrospectRequest, isSchemaObjectRequest } from './types.ts'

export class IntrospectionCache {
  private cache = new Map<string, Promise<unknown>>()

  /** The cached result of `request`, else the one `load` returns; a failed load is not kept. */
  get<T>(connectionId: string, database: string | undefined, request: IntrospectRequest, load: () => Promise<T>) {
    const key = JSON.stringify([
      connectionId,
      database ?? null,
      request.kind,
      'schema' in request ? request.schema : '',
      'table' in request ? request.table : '',
    ])
    let result = this.cache.get(key) as Promise<T> | undefined
    if (!result) {
      result = load()
      result.catch(() => this.cache.delete(key))
      this.cache.set(key, result)
    }
    return result
  }

  /** Drops cached entries of a connection; with a request only that entry and everything below it, in the request's database. */
  invalidate(connectionId: string, request?: IntrospectRequest, database?: string) {
    const prefix = JSON.stringify([connectionId]).slice(0, -1)
    for (const key of this.cache.keys()) {
      if (!key.startsWith(prefix)) continue
      const [, db, kind, schema, table] = JSON.parse(key) as [string, string | null, string, string, string]
      if (request && db !== (database ?? null)) continue
      const below =
        !request ||
        request.kind === 'schemas' ||
        (request.kind === 'databases' && kind === 'databases') ||
        (request.kind === 'tables' && schema === request.schema) ||
        // Refreshing a table (its columns) also drops its indexes and foreign keys.
        (request.kind === 'columns' &&
          (kind === 'columns' || kind === 'indexes' || kind === 'foreignKeys') &&
          schema === request.schema &&
          table === request.table) ||
        (request.kind === 'indexes' && kind === 'indexes' && schema === request.schema && table === request.table) ||
        (request.kind === 'routines' && kind === 'routines' && schema === request.schema) ||
        (request.kind === 'foreignKeys' && kind === 'foreignKeys' && schema === request.schema) ||
        (isSchemaObjectRequest(request) && kind === request.kind && schema === request.schema)
      if (below) this.cache.delete(key)
    }
  }
}
