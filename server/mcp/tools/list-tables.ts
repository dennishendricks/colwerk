// MCP tool list-tables: the tables and views of a schema with row estimates and comments
import { limitList, MCP_LIST_ITEMS } from '#core'
import { z } from 'zod'
import { connectionInput, schemaInput } from '../../utils/mcp-inputs.ts'

export default defineMcpTool({
  name: 'list-tables',
  title: 'List tables',
  description: `Lists the tables and views of a schema with estimated row counts and comments.

WHEN TO USE: To find the tables relevant for a question. Use describe-table for their columns, or search-schema to
find tables and columns by name across all schemas.
rowEstimate comes from the catalog statistics and may be outdated; it is null for views.
At most ${MCP_LIST_ITEMS} entries per call; "complete: false" means some were left out, so narrow
the list down with "filter".`,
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
    complete: z.boolean(),
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  async handler({ connectionId, database, schema, filter }) {
    return audited('list-tables', connectionId, async () => {
      const connection = await connectionOf(connectionId)
      const db = await databaseOf(connection, database)
      const tables = await tablesOf(connection, schema, db)
      const needle = filter?.toLowerCase()
      const { items, complete } = limitList(
        tables
          .filter((t) => !needle || t.name.toLowerCase().includes(needle))
          .map((t) => ({ name: t.name, type: t.kind, rowEstimate: t.rowEstimate, comment: t.comment })),
      )
      return structured({ tables: items, complete })
    })
  },
})
