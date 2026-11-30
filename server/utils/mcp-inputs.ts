// Input fields and texts shared by the MCP tools; imported explicitly, since scripts/docs-data.ts loads the tools
// outside Nitro.
import { drivers, isLakehouse } from '#core'
import { z } from 'zod'

export const connectionInput = {
  connectionId: z.string().describe('connectionId from list-connections'),
  database: z
    .string()
    .optional()
    .describe("One of the connection's databases from list-connections; defaults to the connection's own"),
}

export const schemaInput = z.string().describe('Schema name from list-schemas')

/** The SQL dialect of every engine, for the descriptions of list-connections. */
export const dialectList = [
  drivers
    .filter((d) => !isLakehouse(d.dialect))
    .map((d) => `${d.dialect} (${d.label})`)
    .join(', '),
  `The dialects ${drivers
    .filter((d) => isLakehouse(d.dialect))
    .map((d) => `${d.dialect} (${d.label})`)
    .join(', ')} are queried with DuckDB SQL.`,
].join('.\n')
