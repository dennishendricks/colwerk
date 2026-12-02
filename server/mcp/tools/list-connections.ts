// MCP tool list-connections: the configured connections with engine, databases and whether they are reachable
import { type ConnectionSummary, drivers } from '#core'
import { z } from 'zod'
import { dialectList } from '../../utils/mcp-inputs.ts'

const PROBE_TIMEOUT_MS = 5000

// Reuses the metadata session and its cache: a connection counts as reachable once its schemas were read.
async function probe(connection: ConnectionSummary): Promise<string[]> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`No response within ${PROBE_TIMEOUT_MS / 1000} s`)), PROBE_TIMEOUT_MS)
  })
  try {
    return await Promise.race([
      (async () => {
        await workbench.introspect(sessionId(connection), { kind: 'schemas' })
        return databasesOf(connection)
      })(),
      timeout,
    ])
  } finally {
    clearTimeout(timer)
  }
}

export default defineMcpTool({
  name: 'list-connections',
  title: 'List connections',
  description: `Lists the database connections configured in Colwerk, with their databases and whether they are reachable.

WHEN TO USE: Always call this first. Every other tool needs a connectionId from this list.
Write SQL in the dialect given in "dialect": ${dialectList}
Names are not unique; identify a connection by connectionId.
"databases" are the databases the connection can address: pass one as "database" to the other tools to work in it
(defaults to the connection's own). For MySQL/MariaDB and ClickHouse a database is also the schema.`,
  outputSchema: {
    connections: z.array(
      z.object({
        connectionId: z.string(),
        name: z.string(),
        folder: z.string().nullable(),
        dialect: z.string(),
        dialectLabel: z.string(),
        readOnly: z.boolean(),
        databases: z.array(z.string()),
        status: z.enum(['connected', 'unreachable']),
        error: z.string().optional(),
      }),
    ),
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  async handler() {
    return audited('list-connections', undefined, async () => {
      const connections = await store.list()
      return structured({
        connections: await Promise.all(
          connections.map(async (c) => {
            const base = {
              connectionId: c.id,
              name: c.name,
              folder: c.folder ?? null,
              dialect: c.dialect,
              dialectLabel: drivers.find((d) => d.dialect === c.dialect)?.label ?? c.dialect,
              readOnly: c.readOnly === true,
            }
            try {
              return { ...base, databases: await probe(c), status: 'connected' as const }
            } catch (e) {
              const database = c.database ?? c.file
              return {
                ...base,
                databases: database ? [database] : [],
                status: 'unreachable' as const,
                error: (e as Error).message,
              }
            }
          }),
        ),
      })
    })
  },
})
