// MCP prompt explore-database: overview of a database through the MCP tools
import { z } from 'zod'

export default defineMcpPrompt({
  name: 'explore-database',
  description: 'Overview of a database: schemas, the largest tables, what they are for and how they are related.',
  inputSchema: {
    connection: z.string().describe('Name of the connection in Colwerk'),
    database: z.string().optional().describe("Database of the connection; defaults to the connection's own"),
  },
  handler: async ({ connection, database }) =>
    `Give me an overview of the Colwerk connection "${connection}"${database ? `, database "${database}"` : ''}.
Find its connectionId with list-connections. Use list-schemas and list-tables to find the schemas and the largest
tables (by rowEstimate), describe-table for the important ones and list-relations for how they are connected.
Summarize what the database is for, its main entities and their join paths. Do not run queries for this.`,
})
