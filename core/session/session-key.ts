// Keys of the workbench's sessions (which connection and login, whose session and what for) and the connection check
// the features on top of the workbench start with
import { sqlDialect, type SplitDialect } from '../../engines/index.ts'
import { AppError, type ConnectionConfig, type Dialect } from '../types/index.ts'
import type { Workbench } from './workbench.ts'

/** The login a session connects with: the editor's, or the one of MCP clients (own login or sandbox, see mcpConfig). */
export type SessionScope = 'ui' | 'mcp'

/**
 * What a session of an owner is for: its statements (`main`), a dry run or a grid save beside them, the session
 * monitor of a connection, or the two sides of a data compare or import.
 */
export type SessionPurpose = 'main' | 'dry' | 'edit' | 'monitor' | 'source' | 'target'

/** A connection, with the login of `scope` (default 'ui'), in `database` (undefined: the configured one). */
export interface ConnectionRef {
  connectionId: string
  scope?: SessionScope
  database?: string
}

/**
 * A session of the workbench: the one of `owner` (an editor tab, an MCP call, a data compare or import run) for
 * `purpose` (default 'main'). Another connection, scope or database for the same owner and purpose replaces the
 * session. `cancel` and `close` work on all sessions of an owner.
 */
export interface SessionKey extends ConnectionRef {
  owner: string
  purpose?: SessionPurpose
}

type Refusal = { key: string; message: string }

/**
 * The configuration and SQL dialect of the connection, checked for a feature: `writes` refuses read-only connections,
 * `dialects` the engines without the feature (with `unsupported`).
 */
export async function connectionFor(
  wb: Workbench,
  ref: ConnectionRef,
  needs: { writes?: Refusal; dialects?: readonly Dialect[]; unsupported?: Refusal } = {},
): Promise<{ config: ConnectionConfig; dialect: SplitDialect }> {
  const config = await wb.config(ref.connectionId, ref.scope)
  if (needs.writes && config.readOnly) throw new AppError(needs.writes.key, needs.writes.message)
  if (needs.dialects && needs.unsupported && !needs.dialects.includes(config.dialect)) {
    throw new AppError(needs.unsupported.key, needs.unsupported.message)
  }
  return { config, dialect: sqlDialect(config.dialect) }
}
