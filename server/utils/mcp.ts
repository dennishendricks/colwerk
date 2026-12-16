// Shared by the MCP tools: request handling, audit, sessions, schema lookups and the read guard (core/mcp/read.ts)
import { AsyncLocalStorage } from 'node:async_hooks'
import {
  AppError,
  checkRead as checkSql,
  type ConnectionSummary,
  type Dialect,
  drivers,
  engines,
  guarded as guard,
  limitText,
  MCP_SCHEMA_TABLES,
  type MaskOptions,
  maskMethodOf,
  ownMcpSessions,
  type ReadAudit,
  type ReadContext,
  type SessionScope,
  readQuery as read,
  type SessionKey,
  sqlDialect,
  sqlDialects,
  type TableInfo,
} from '#core'

// Shared by the tools in server/mcp/tools. Every tool except open-query only reads.

// Sandboxed DuckDB sessions read the file as of their opening; they are closed once no MCP request runs anymore,
// so the next request sees the editor's changes and the file is not held.
const sandboxes = new Set<string>()
let running = 0
const client = new AsyncLocalStorage<string>()

/** Runs one MCP request of `clientName` (server/mcp/index.ts). */
export async function mcpRequest<T>(clientName: string, next: () => Promise<T>): Promise<T> {
  running++
  try {
    return await client.run(clientName, next)
  } finally {
    if (--running === 0) {
      const ids = [...sandboxes]
      sandboxes.clear()
      await Promise.all(ids.map((id) => workbench.closeConnection(id, 'mcp')))
    }
  }
}

export async function connectionOf(connectionId: string): Promise<ConnectionSummary> {
  const config = (await store.list()).find((c) => c.id === connectionId)
  if (!config) {
    throw createError({
      statusCode: 404,
      message: `Unknown connectionId '${connectionId}'. Call list-connections for valid ids.`,
    })
  }
  return config
}

/** Scope of the connection's MCP sessions in the workbench (see ownMcpSessions); call inside dbCall. */
export function mcpScope(connection: ConnectionSummary): SessionScope {
  if (workbench.isDisconnected(connection.id)) {
    throw new AppError('disconnected', 'The connection is disconnected.', { code: 'EDISCONNECTED' })
  }
  if (!ownMcpSessions(connection)) return 'ui'
  if (engines[connection.dialect].capabilities.mcpSandbox) sandboxes.add(connection.id)
  return 'mcp'
}

// Details a tool call adds to its audit entry while it runs (readQuery fills in the SQL and row count).
const auditing = new AsyncLocalStorage<ReadAudit>()

/** Runs a tool call and records it in the audit log (server/utils/audit.ts), also when it fails. Never records result rows. */
export async function audited<T>(
  tool: string,
  connectionId: string | undefined,
  fn: () => Promise<T>,
  sql?: string,
): Promise<T> {
  const details: ReadAudit = { sql }
  const at = new Date().toISOString()
  const started = performance.now()
  let failure: { message: string; timeout: boolean } | undefined
  try {
    return await auditing.run(details, fn)
  } catch (e) {
    const code = (e as { data?: { code?: string } }).data?.code ?? (e as { code?: string }).code
    failure = { message: (e as Error).message, timeout: code === 'ETIMEOUT' }
    throw e
  } finally {
    const connection = connectionId
      ? (await store.list().catch(() => [])).find((c) => c.id === connectionId)
      : undefined
    recordAudit({
      at,
      client: client.getStore() ?? 'unknown',
      tool,
      connectionId,
      connectionName: connection?.name,
      ...details,
      durationMs: Math.round(performance.now() - started),
      status: !failure ? 'ok' : failure.timeout ? 'timeout' : 'error',
      error: failure?.message.slice(0, 1000),
    })
  }
}

const supportsDatabases = (connection: ConnectionSummary) =>
  !!drivers.find((d) => d.dialect === connection.dialect)?.capabilities.supportsDatabases

/** The databases a tool can address: those of the server where the engine can switch, otherwise the configured one. */
export async function databasesOf(connection: ConnectionSummary): Promise<string[]> {
  if (supportsDatabases(connection)) {
    const databases = await dbCall(() =>
      workbench.introspect(connection.id, { kind: 'databases' }, false, undefined, mcpScope(connection)),
    )
    return databases.map((d) => d.name)
  }
  const database = connection.database ?? connection.file
  return database ? [database] : []
}

/** Checks the `database` input of a tool; undefined means the connection's own database. */
export async function databaseOf(connection: ConnectionSummary, database?: string): Promise<string | undefined> {
  if (database === undefined || database === '' || database === connection.database) return undefined
  const databases = await databasesOf(connection)
  if (!supportsDatabases(connection) || !databases.includes(database)) {
    throw createError({
      statusCode: 404,
      message: `Database '${database}' is not available through this connection. Available: ${
        databases.join(', ') || 'none'
      }.`,
    })
  }
  return database
}

/** Checks that `schema` exists (its name is the database on MySQL and ClickHouse). */
export async function schemaOf(connection: ConnectionSummary, schema: string, database?: string): Promise<void> {
  const schemas = await dbCall(() =>
    workbench.introspect(connection.id, { kind: 'schemas' }, false, database, mcpScope(connection)),
  )
  if (!schemas.some((s) => s.name === schema)) {
    throw createError({
      statusCode: 404,
      message: `Schema '${schema}' not found. Call list-schemas for valid names.`,
    })
  }
}

/** The tables and views of `schema`, which must exist. */
export async function tablesOf(connection: ConnectionSummary, schema: string, database?: string): Promise<TableInfo[]> {
  await schemaOf(connection, schema, database)
  return dbCall(() =>
    workbench.introspect(connection.id, { kind: 'tables', schema }, false, database, mcpScope(connection)),
  )
}

export async function tableOf(
  connection: ConnectionSummary,
  schema: string,
  table: string,
  database?: string,
): Promise<TableInfo> {
  const info = (await tablesOf(connection, schema, database)).find((t) => t.name === table)
  if (!info) {
    throw createError({
      statusCode: 404,
      message: `Table '${table}' not found in schema '${schema}'. Call list-tables for valid names.`,
    })
  }
  return info
}

// Not `quoteIdent`: the app's auto-import of that name also reaches the MCP tools, through the types of the /mcp route.
export const quoteName = (name: string, dialect: Dialect) => sqlDialects[sqlDialect(dialect)].quoteIdent(name)

// The read-only guard lives in core (core/mcp/read.ts); here it gets the server's sessions, masking and audit entry, and
// its errors their HTTP status.
const readContext = (): ReadContext => ({
  workbench,
  scope: mcpScope,
  masks: masksMcp,
  maskOptions,
  audit: auditing.getStore(),
})

/** See checkRead of core/mcp/read.ts. */
export const checkRead = (connection: ConnectionSummary, sql: string, source?: MaskOptions['source']) =>
  dbCall(() => checkSql(readContext(), connection, sql, source))

/** See guarded of core/mcp/read.ts. */
export const guarded = <T>(
  connection: ConnectionSummary,
  database: string | undefined,
  fn: (key: SessionKey) => Promise<T>,
) => dbCall(() => guard(readContext(), connection, database, fn))

/** See readQuery of core/mcp/read.ts. */
export const readQuery = (
  connection: ConnectionSummary,
  sql: string,
  rowLimit: number,
  options?: { source?: MaskOptions['source']; database?: string },
) => dbCall(() => read(readContext(), connection, sql, rowLimit, options))

/** A tool result with `structuredContent` (matching the tool's `outputSchema`) and the same JSON as text for older clients. */
export const structured = <T extends Record<string, unknown>>(value: T) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(value) }],
  structuredContent: value,
})

/**
 * Tables, views, columns and foreign keys of a schema in the connection's own database, as Markdown: at most
 * MCP_SCHEMA_TABLES tables and MCP_ANSWER_CHARS characters, with a note when something was left out.
 */
export async function schemaMarkdown(connectionId: string, schema: string): Promise<string> {
  const connection = await connectionOf(connectionId)
  const tables = await tablesOf(connection, schema)
  const lines = [`# Schema ${schema} (${connection.name}, ${connection.dialect})`]
  if (tables.length > MCP_SCHEMA_TABLES) {
    lines.push(
      '',
      `Only the first ${MCP_SCHEMA_TABLES} of ${tables.length} tables and views are described. Use the tools ` +
        'list-tables, search-schema and describe-table for the others.',
    )
  }
  for (const t of tables.slice(0, MCP_SCHEMA_TABLES)) {
    const columns = await dbCall(() =>
      workbench.introspect(
        connection.id,
        { kind: 'columns', schema, table: t.name },
        false,
        undefined,
        mcpScope(connection),
      ),
    )
    const masking = masksMcp(connection) ? await maskOptions(connection, { schema, table: t.name }) : undefined
    lines.push('', `## ${t.name} (${t.kind}${t.rowEstimate === null ? '' : `, ~${t.rowEstimate} rows`})`)
    if (t.comment) lines.push('', t.comment)
    lines.push('')
    for (const c of columns) {
      const flags = [
        c.primaryKey && 'primary key',
        !c.nullable && 'not null',
        c.references && `-> ${c.references.schema}.${c.references.table}.${c.references.column}`,
        masking && maskMethodOf(c.name, masking) && 'masked',
      ].filter(Boolean)
      lines.push(
        `- ${c.name} ${c.type}${flags.length ? ` (${flags.join(', ')})` : ''}${c.comment ? `: ${c.comment}` : ''}`,
      )
    }
  }
  return limitText(lines.join('\n')).text
}
