// MCP tool sample-rows: a few rows of a table or view as JSON objects, masked where the connection masks PII
import { z } from 'zod'
import { connectionInput, schemaInput } from '../../utils/mcp-inputs.ts'

export default defineMcpTool({
  name: 'sample-rows',
  title: 'Sample rows',
  description: `Returns a few rows of a table or view as JSON objects, in no particular order.

WHEN TO USE: To understand what the values of a table look like (formats, codes, typical ranges).
Columns with personal data may be masked (\`***\`, partial values or hashes) when the connection masks PII.
WHEN NOT TO USE: For analyses, counts or anything that needs all rows; use run-query with filters and aggregations.`,
  inputSchema: {
    ...connectionInput,
    schema: schemaInput,
    table: z.string().describe('Table or view name from list-tables'),
    limit: z.number().int().min(1).max(50).default(10).describe('Number of rows (1-50)'),
  },
  outputSchema: { rows: z.array(z.record(z.string(), z.unknown())) },
  annotations: { readOnlyHint: true, openWorldHint: false },
  async handler({ connectionId, database, schema, table, limit }) {
    return audited('sample-rows', connectionId, async () => {
      const connection = await connectionOf(connectionId)
      const db = await databaseOf(connection, database)
      await tableOf(connection, schema, table, db)
      const { dialect } = connection
      const sql = `select * from ${quoteName(schema, dialect)}.${quoteName(table, dialect)}`
      const set = (await readQuery(connection, sql, limit, { source: { schema, table }, database: db })).resultSets[0]
      return structured({
        rows: set?.rows.map((row) => Object.fromEntries(set.columns.map((c, i) => [c.name, row[i]]))) ?? [],
      })
    })
  },
})
