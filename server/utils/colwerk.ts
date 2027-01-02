// Server singletons (connection store, workbench), dbCall error mapping and validation of connection request bodies
import {
  AppError,
  connectionBody,
  type ConnectionInput,
  ConnectionStore,
  DbError,
  importSources,
  mcpConfig,
  Workbench,
} from '#core'
import type { H3Event } from 'h3'
import { z } from 'zod'
// Explicit, so tests can load this file outside Nitro.
import { parseWith } from './body.ts'

/** The connection store, with its own errors (a missing encryption key) answered like those of the database. */
export class ServerStore extends ConnectionStore {
  override get(...args: Parameters<ConnectionStore['get']>) {
    return dbCall(() => super.get(...args))
  }

  override resolve(...args: Parameters<ConnectionStore['resolve']>) {
    return dbCall(() => super.resolve(...args))
  }

  override save(...args: Parameters<ConnectionStore['save']>) {
    return dbCall(() => super.save(...args))
  }

  override maskKey() {
    return dbCall(() => super.maskKey())
  }
}

export const store = new ServerStore()
// Sessions of scope `mcp` log in as MCP clients do (server/utils/mcp.ts).
export const workbench = new Workbench(
  async (id, scope) => (scope === 'mcp' ? mcpConfig(await store.get(id)) : store.get(id)),
  (id, fingerprint) => store.setSshHostKey(id, fingerprint),
)

/** Closes the sessions of a connection, the editor's and the MCP clients'. */
export const closeSessions = (id: string) => workbench.closeConnection(id)

/**
 * Maps database errors to 400 with the driver message; everything else stays a 500. Errors of Colwerk
 * itself carry their `key` and `params`, so the UI can show them in its language.
 */
export async function dbCall<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (e) {
    if (e instanceof DbError) {
      throw createError({
        statusCode: 400,
        message: e.message,
        data: {
          code: e.code,
          position: e.position,
          transaction: e.transaction,
          ...(e instanceof AppError && { key: e.key, params: e.params }),
        },
      })
    }
    throw e
  }
}

/** Runs `fn` if the client goes away (reload, window closed) before the response is sent. */
export function onClientGone(event: H3Event, fn: () => unknown) {
  const res = event.node.res
  res.once('close', () => res.writableFinished || fn())
}

/** Database other than the connection's default; undefined (or empty) is the default. */
export function parseDatabase(database: unknown): string | undefined {
  if (database === undefined || database === null || database === '') return undefined
  if (typeof database !== 'string') throw createError({ statusCode: 400, message: 'Invalid database' })
  return database
}

/** A connection to save or test (core/connections/connection-body.ts), else a 400 error. */
export const parseConnection = (body: unknown): ConnectionInput => parseWith(connectionBody, body ?? {})

/** The import source named in a request body. */
export const importSourceField = z.enum(importSources, { error: 'Unknown import source' })
