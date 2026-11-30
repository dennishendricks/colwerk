// MCP prompt optimize-query: review a query with its plan and open an improved one
import { z } from 'zod'

export default defineMcpPrompt({
  name: 'optimize-query',
  description: 'Review a query and its execution plan, and open an improved version in the editor.',
  inputSchema: {
    connection: z.string().describe('Name of the connection in Colwerk'),
    sql: z.string().describe('The query to optimize'),
  },
  handler: async ({ connection, sql }) =>
    `Optimize this query for the Colwerk connection "${connection}":

${sql}

Find the connectionId and the SQL dialect with list-connections. Look at the tables with describe-table, the plan
with explain-query and full scans with check-query. Explain what makes the query slow and suggest indexes if they
help. Open the improved query with open-query; do not run statements that change data or structures.`,
})
