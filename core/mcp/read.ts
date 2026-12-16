// Read-only queries of MCP clients: the check of the SQL, the dialect's read-only guard, masking and size limits
import { engines, sqlDialect, sqlDialects } from '../../engines/index.ts'
import type { ConnectionSummary } from '../connections/store.ts'
import type { SessionKey, SessionScope } from '../session/session-key.ts'
import type { Workbench } from '../session/workbench.ts'
import { isSelectStatement } from '../sql/split.ts'
import { AppError, DbError, type QueryResult } from '../types/index.ts'
import { limitRows } from './limits.ts'
import { createMasker, type MaskOptions, maskViolation } from './masking.ts'

/** Statement timeout for queries run by an MCP client. */
export const QUERY_TIMEOUT_SECONDS = 30

/** Details of a tool call's audit entry that the reads fill in. */
export interface ReadAudit {
  sql?: string
  rowCount?: number
  masked?: string[]
}

/** What the reads need from the server. */
export interface ReadContext {
  workbench: Pick<Workbench, 'execute' | 'close'>
  /** Scope of the connection's MCP introspection (see ownMcpSessions); throws if it is disconnected. */
  scope(connection: ConnectionSummary): SessionScope
  /** Whether MCP answers of `connection` are masked. */
  masks(connection: ConnectionSummary): boolean
  /** Masking options for results of `connection`. */
  maskOptions(connection: ConnectionSummary, source?: MaskOptions['source']): Promise<MaskOptions>
  /** Audit entry of the running tool call, if any. */
  audit?: ReadAudit
}

/**
 * Checks that `sql` is one SELECT/WITH statement and, with masking on (connection option `maskMcp`), names no masked
 * column; returns the masking options. Records the SQL in the audit entry first, so that refused SQL is logged too.
 */
export async function checkRead(
  context: ReadContext,
  connection: ConnectionSummary,
  sql: string,
  source?: MaskOptions['source'],
): Promise<MaskOptions | undefined> {
  const dialect = sqlDialect(connection.dialect)
  if (context.audit) context.audit.sql = sql
  if (!isSelectStatement(sql, dialect)) {
    throw new AppError('mcpNotSelect', 'Only a single SELECT or WITH statement is allowed.')
  }
  const masking = context.masks(connection) ? await context.maskOptions(connection, source) : undefined
  const violation = masking && maskViolation(sql, dialect, masking)
  if (violation) {
    throw new AppError(
      'mcpMaskedColumns',
      `${violation} Masked columns contain personal data and cannot be read, filtered or joined on by MCP clients.`,
    )
  }
  return masking
}

/**
 * Runs `fn` in a tab of its own inside the dialect's `readOnlyGuard`, closed afterwards. Database errors get a hint
 * for the assistant: the dialect to write, or check-query after a timeout. With masking on, the database's message of
 * the statement is replaced by its error code.
 */
export async function guarded<T>(
  context: ReadContext,
  connection: ConnectionSummary,
  database: string | undefined,
  fn: (key: SessionKey) => Promise<T>,
): Promise<T> {
  const dialect = sqlDialect(connection.dialect)
  // Always a session of the MCP configuration (scope `mcp`, see mcpConfig): one statement per call.
  const key: SessionKey = { connectionId: connection.id, scope: 'mcp', database, owner: crypto.randomUUID() }
  let statement = false
  try {
    // Refuses disconnected connections.
    context.scope(connection)
    // On read-only connections the session setting may already protect; setting it again may be refused.
    if (!(engines[connection.dialect].capabilities.readOnlySession && connection.readOnly)) {
      await context.workbench.execute(key, sqlDialects[dialect].readOnlyGuard, 1, QUERY_TIMEOUT_SECONDS)
    }
    statement = true
    return await fn(key)
  } catch (e) {
    if (!(e instanceof DbError)) throw e
    const hint =
      e.code === 'ETIMEOUT'
        ? ' Narrow the query down, or call check-query to find full scans of large tables.'
        : ` Write SQL in the dialect '${connection.dialect}' (see list-connections) and check names with describe-table.`
    // Messages of the statement may quote values (`invalid input syntax for type integer: "jane@example.com"`); errors
    // of Colwerk itself (AppError) and of the login before it do not.
    const message =
      statement && context.masks(connection) && !(e instanceof AppError)
        ? `The database refused the query (error code ${e.code ?? 'unknown'}). Its message is withheld because ` +
          'the connection masks personal data.'
        : e.message
    const error =
      e instanceof AppError
        ? new AppError(e.key, message + hint, { code: e.code, params: e.params })
        : new DbError(message + hint, e.code, e.position)
    error.transaction = e.transaction
    throw error
  } finally {
    await context.workbench.close(key.owner)
  }
}

/**
 * Runs one SELECT/WITH statement (see checkRead) in a session of its own, closed afterwards. Masked columns of the
 * result are replaced; `source` is the table a generated statement reads (sample-rows). Long cells are cut, and rows
 * past the size limit of an answer left out (`sizeLimited`, core/mcp/limits.ts).
 */
export async function readQuery(
  context: ReadContext,
  connection: ConnectionSummary,
  sql: string,
  rowLimit: number,
  options: { source?: MaskOptions['source']; database?: string } = {},
): Promise<QueryResult & { sizeLimited?: boolean }> {
  const masked = await maskedQuery(context, connection, sql, rowLimit, options)
  let sizeLimited = false
  const resultSets = masked.resultSets.map((set) => {
    const { rows, dropped } = limitRows(set.rows)
    sizeLimited ||= dropped
    return { ...set, rows, truncated: set.truncated || dropped }
  })
  return { ...masked, resultSets, sizeLimited }
}

async function maskedQuery(
  context: ReadContext,
  connection: ConnectionSummary,
  sql: string,
  rowLimit: number,
  options: { source?: MaskOptions['source']; database?: string },
): Promise<QueryResult> {
  const masking = await checkRead(context, connection, sql, options.source)
  const result = await guarded(context, connection, options.database, (key) =>
    context.workbench.execute(key, sql, rowLimit, QUERY_TIMEOUT_SECONDS),
  )
  const details = context.audit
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
