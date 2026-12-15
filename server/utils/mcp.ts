// Shared by the MCP tools: request handling, audit, sessions, schema lookups and the read-only query guard
import { AsyncLocalStorage } from 'node:async_hooks'
import {
  AppError,
  type ConnectionSummary,
  createMasker,
  type Dialect,
  drivers,
  engines,
  isSelectStatement,
  limitRows,
  limitText,
  MCP_SCHEMA_TABLES,
  type MaskOptions,
  maskMethodOf,
  maskViolation,
  ownMcpSessions,
  type QueryResult,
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
      await Promise.all(ids.map((id) => workbench.closeConnection(id)))
    }
  }
}

/** Statement timeout for queries run by an MCP client. */
export const QUERY_TIMEOUT_SECONDS = 30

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

/** Workbench id of the connection's MCP sessions (see ownMcpSessions); call inside dbCall. */
export function sessionId(connection: ConnectionSummary): string {
  if (workbench.isDisconnected(connection.id)) {
    throw new AppError('disconnected', 'The connection is disconnected.', { code: 'EDISCONNECTED' })
  }
  if (!ownMcpSessions(connection)) return connection.id
  const id = `mcp:${connection.id}`
  if (engines[connection.dialect].capabilities.mcpSandbox) sandboxes.add(id)
  return id
}

// Details a tool call adds to its audit entry while it runs (readQuery fills in the SQL and row count).
const auditing = new AsyncLocalStorage<{ sql?: string; rowCount?: number; masked?: string[] }>()

/** Runs a tool call and records it in the audit log (server/utils/audit.ts), also when it fails. Never records result rows. */
export async function audited<T>(
  tool: string,
  connectionId: string | undefined,
  fn: () => Promise<T>,
  sql?: string,
): Promise<T> {
  const details: { sql?: string; rowCount?: number; masked?: string[] } = { sql }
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
    const databases = await dbCall(() => workbench.introspect(sessionId(connection), { kind: 'databases' }))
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
  const schemas = await dbCall(() => workbench.introspect(sessionId(connection), { kind: 'schemas' }, false, database))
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
  return dbCall(() => workbench.introspect(sessionId(connection), { kind: 'tables', schema }, false, database))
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

/**
 * Checks that `sql` is one SELECT/WITH statement and, with masking on (connection option `maskMcp`), names no masked
 * column; returns the masking options. Records the SQL in the audit entry first, so that refused SQL is logged too.
 */
export async function checkRead(
  connection: ConnectionSummary,
  sql: string,
  source?: MaskOptions['source'],
): Promise<MaskOptions | undefined> {
  const dialect = sqlDialect(connection.dialect)
  const details = auditing.getStore()
  if (details) details.sql = sql
  if (!isSelectStatement(sql, dialect)) {
    throw createError({ statusCode: 400, message: 'Only a single SELECT or WITH statement is allowed.' })
  }
  const masking = masksMcp(connection) ? await maskOptions(connection, source) : undefined
  const violation = masking && maskViolation(sql, dialect, masking)
  if (violation) {
    throw createError({
      statusCode: 400,
      message: `${violation} Masked columns contain personal data and cannot be read, filtered or joined on by MCP clients.`,
    })
  }
  return masking
}

/**
 * Runs `fn` in a tab of its own inside the dialect's `readOnlyGuard`, closed afterwards. Database errors get a hint
 * for the assistant: the dialect to write, or check-query after a timeout. With masking on, the database's message of
 * the statement is replaced by its error code.
 */
export async function guarded<T>(
  connection: ConnectionSummary,
  database: string | undefined,
  fn: (tabId: string, id: string) => Promise<T>,
): Promise<T> {
  const dialect = sqlDialect(connection.dialect)
  const tabId = `mcp:${crypto.randomUUID()}`
  let statement = false
  try {
    return await dbCall(async () => {
      // Always a session of the MCP configuration (`mcp:<id>`, see mcpConfig): one statement per call.
      sessionId(connection)
      const id = `mcp:${connection.id}`
      // On read-only connections the session setting may already protect; setting it again may be refused.
      if (!(engines[connection.dialect].capabilities.readOnlySession && connection.readOnly)) {
        await workbench.execute(tabId, id, sqlDialects[dialect].readOnlyGuard, 1, QUERY_TIMEOUT_SECONDS, database)
      }
      statement = true
      return fn(tabId, id)
    })
  } catch (e) {
    const err = e as { statusCode?: number; message: string; data?: { code?: string; key?: string } }
    if (err.statusCode !== 400) throw e
    const hint =
      err.data?.code === 'ETIMEOUT'
        ? ' Narrow the query down, or call check-query to find full scans of large tables.'
        : ` Write SQL in the dialect '${connection.dialect}' (see list-connections) and check names with describe-table.`
    // Messages of the statement may quote values (`invalid input syntax for type integer: "jane@example.com"`); errors
    // of Colwerk itself (with a key) and of the login before it do not.
    const message =
      statement && masksMcp(connection) && !err.data?.key
        ? `The database refused the query (error code ${err.data?.code ?? 'unknown'}). Its message is withheld because ` +
          'the connection masks personal data.'
        : err.message
    throw createError({ statusCode: 400, message: message + hint, data: err.data })
  } finally {
    await workbench.closeTab(tabId)
  }
}

/**
 * Runs one SELECT/WITH statement (see checkRead) in a session of its own, closed afterwards. Masked columns of the
 * result are replaced; `source` is the table a generated statement reads (sample-rows). Long cells are cut, and rows
 * past the size limit of an answer left out (`sizeLimited`, core/mcp/limits.ts).
 */
export async function readQuery(
  connection: ConnectionSummary,
  sql: string,
  rowLimit: number,
  options: { source?: MaskOptions['source']; database?: string } = {},
): Promise<QueryResult & { sizeLimited?: boolean }> {
  const masked = await maskedQuery(connection, sql, rowLimit, options)
  let sizeLimited = false
  const resultSets = masked.resultSets.map((set) => {
    const { rows, dropped } = limitRows(set.rows)
    sizeLimited ||= dropped
    return { ...set, rows, truncated: set.truncated || dropped }
  })
  return { ...masked, resultSets, sizeLimited }
}

async function maskedQuery(
  connection: ConnectionSummary,
  sql: string,
  rowLimit: number,
  options: { source?: MaskOptions['source']; database?: string },
): Promise<QueryResult> {
  const masking = await checkRead(connection, sql, options.source)
  const result = await guarded(connection, options.database, (tabId, id) =>
    workbench.execute(tabId, id, sql, rowLimit, QUERY_TIMEOUT_SECONDS, options.database),
  )
  const details = auditing.getStore()
  if (details) details.rowCount = result.resultSets[0]?.rows.length ?? 0
  if (!masking) return result
  const masked = new Set<string>()
  const resultSets = result.resultSets.map((set) => {
    const masker = createMasker(set.columns, masking)
    for (const name of masker.masked) masked.add(name)
    return { ...set, columns: masker.columns, rows: masker.mask(set.rows) }
  })
  if (details && masked.size) details.masked = [...masked]
  return { ...result, resultSets }
}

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
      workbench.introspect(sessionId(connection), { kind: 'columns', schema, table: t.name }),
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
