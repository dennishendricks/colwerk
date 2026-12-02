// MCP tool list-tables: the tables and views of a schema with row estimates and comments
import { z } from 'zod'
import { connectionInput, schemaInput } from '../../utils/mcp-inputs.ts'

export default defineMcpTool({
  name: 'list-tables',
  title: 'List tables',
  description: `Lists the tables and views of a schema with estimated row counts and comments.

WHEN TO USE: To find the tables relevant for a question. Use describe-table for their columns, or search-schema to
find tables and columns by name across all schemas.
rowEstimate comes from the catalog statistics and may be outdated; it is null for views.`,
  inputSchema: {
    ...connectionInput,
    schema: schemaInput,
    filter: z.string().optional().describe('Only names containing this text (case-insensitive)'),
  },
  outputSchema: {
    tables: z.array(
      z.object({
        name: z.string(),
        type: z.enum(['table', 'view', 'materialized view']),
        rowEstimate: z.number().nullable(),
        comment: z.string().nullable(),
      }),
    ),
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  async handler({ connectionId, database, schema, filter }) {
    return audited('list-tables', connectionId, async () => {
      const connection = await connectionOf(connectionId)
      const db = await databaseOf(connection, database)
      const tables = await tablesOf(connection, schema, db)
      const needle = filter?.toLowerCase()
      return structured({
        tables: tables
          .filter((t) => !needle || t.name.toLowerCase().includes(needle))
          .map((t) => ({ name: t.name, type: t.kind, rowEstimate: t.rowEstimate, comment: t.comment })),
      })
    })
  },
})
