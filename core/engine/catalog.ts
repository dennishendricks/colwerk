// Answers an introspection request from the catalog methods of a driver session: wraps their errors, raises
// `objectNotFound` for missing DDL and answers the schema object kinds a catalog has no method for with an empty list
import { AppError, type Catalog, type IntrospectRequest, type IntrospectResult, type Session } from '../types/index.ts'

export async function introspect<R extends IntrospectRequest>(
  session: Pick<Session, 'catalog' | 'introspect'>,
  request: R,
): Promise<IntrospectResult<R>> {
  if (!session.catalog) return session.introspect!(request)
  const { catalog } = session
  let result: Awaited<ReturnType<typeof answer>>
  try {
    result = await answer(catalog, request)
  } catch (e) {
    throw catalog.wrap ? catalog.wrap(e) : e
  }
  if (result === undefined && request.kind === 'ddl') {
    const name = `${request.schema}.${request.name}`
    throw new AppError('objectNotFound', `${name} not found`, { params: { name } })
  }
  return result as IntrospectResult<R>
}

function answer(c: Catalog, r: IntrospectRequest) {
  switch (r.kind) {
    case 'databases':
      return c.databases()
    case 'schemas':
      return c.schemas()
    case 'tables':
      return c.tables(r.schema)
    case 'columns':
      return c.columns(r.schema, r.table)
    case 'indexes':
      return c.indexes(r.schema, r.table)
    case 'routines':
      return c.routines(r.schema)
    case 'foreignKeys':
      return c.foreignKeys(r.schema, r.table)
    case 'ddl':
      return c.ddl(r.schema, r.name, r.object)
    case 'sequences':
      return c.sequences?.(r.schema) ?? []
    case 'triggers':
      return c.triggers?.(r.schema, r.table) ?? []
    case 'types':
      return c.types?.(r.schema) ?? []
    case 'checks':
      return c.checks?.(r.schema, r.table) ?? []
  }
}
