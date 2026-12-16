import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadDriver } from '../core/engine/registry.ts'
import { type ConnectionConfig, schemaObjectKinds, type Session } from '../core/types/index.ts'
import { engines } from '../engines/index.ts'

/** Connections to the databases from docker-compose.yml. */
export const testConnections: Record<'postgres' | 'mysql' | 'mssql' | 'clickhouse' | 'oracle', ConnectionConfig> = {
  postgres: {
    id: 'pg',
    name: 'pg',
    dialect: 'postgres',
    host: '127.0.0.1',
    port: 55432,
    database: 'dbm',
    user: 'dbm',
    password: 'dbm',
  },
  mysql: {
    id: 'my',
    name: 'my',
    dialect: 'mysql',
    host: '127.0.0.1',
    port: 53306,
    database: 'dbm',
    user: 'dbm',
    password: 'dbm',
  },
  mssql: {
    id: 'ms',
    name: 'ms',
    dialect: 'mssql',
    host: '127.0.0.1',
    port: 51433,
    database: 'dbm',
    user: 'sa',
    password: 'Dbm_Passw0rd!',
  },
  clickhouse: {
    id: 'ch',
    name: 'ch',
    dialect: 'clickhouse',
    host: '127.0.0.1',
    port: 58123,
    database: 'dbm',
    user: 'dbm',
    password: 'dbm',
  },
  oracle: {
    id: 'ora',
    name: 'ora',
    dialect: 'oracle',
    host: '127.0.0.1',
    port: 51521,
    database: 'FREEPDB1',
    user: 'dbm',
    password: 'dbm',
  },
}

/** Skips the test when the docker-compose service is not reachable. */
export async function reachable(config: ConnectionConfig): Promise<boolean> {
  try {
    const socket = await Bun.connect({ hostname: config.host!, port: config.port!, socket: { data() {} } })
    socket.end()
    // An open port alone can deceive (ephemeral ports of other tests, TCP self-connect): the databases must log in.
    if (Object.values(testConnections).includes(config))
      await (await (await loadDriver(config.dialect)).connect(config)).close()
    return true
  } catch {
    return false
  }
}

export const tempDir = () => mkdtemp(join(tmpdir(), 'colwerk-test-'))

/**
 * The Nitro auto-imports that server/utils modules use, for tests importing them outside Nuxt: `createError` like
 * h3's, `parseDatabase` as in server/utils/colwerk.ts, and a `store` that holds `connections`.
 */
export function serverGlobals(connections: Record<string, Partial<ConnectionConfig>> = {}) {
  const createError = (e: { statusCode: number; message: string; data?: unknown }) =>
    Object.assign(new Error(e.message), { statusCode: e.statusCode, data: e.data })
  Object.assign(globalThis, {
    createError,
    parseDatabase(database: unknown) {
      if (database === undefined || database === null || database === '') return undefined
      if (typeof database !== 'string') throw createError({ statusCode: 400, message: 'Invalid database' })
      return database
    },
    store: {
      async get(id: string) {
        const config = connections[id]
        if (!config) throw new Error(`Connection ${id} not found`)
        return { id, name: id, ...config }
      },
    },
  })
}

/** Status code, message and data of the error `fn` throws with the `createError` of `serverGlobals`. */
export async function httpErrorOf(fn: () => unknown) {
  try {
    await fn()
  } catch (e) {
    const { statusCode, message, data } = e as { statusCode: number; message: string; data?: unknown }
    return { statusCode, message, data }
  }
  throw new Error('expected an error')
}

/** The `schemaObjects` kinds the session's catalog has a method for, and those the engine's manifest lists. */
export const catalogKinds = (s: Session, dialect: ConnectionConfig['dialect']) => ({
  catalog: schemaObjectKinds.filter((k) => s.catalog[k]),
  manifest: schemaObjectKinds.filter((k) => engines[dialect].capabilities.schemaObjects.includes(k)),
})
