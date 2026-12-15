// MCP tool list-relations: the foreign keys of a schema or table
import { limitList, MCP_LIST_ITEMS } from '#core'
import { z } from 'zod'
import { connectionInput, schemaInput } from '../../utils/mcp-inputs.ts'

export default defineMcpTool({
  name: 'list-relations',
  title: 'List relations',
  description: `Lists the foreign keys of a schema: which columns of a table reference which columns of another table.
Includes foreign keys pointing into or out of the schema.

WHEN TO USE: To get the join paths between tables or an overview of how a schema is connected, in one call instead
of describing every table. \`columns[i]\` references \`refColumns[i]\`.
At most ${MCP_LIST_ITEMS} entries per call; "complete: false" means some were left out, so narrow
the list down with "table".`,
  inputSchema: {
    ...connectionInput,
    schema: schemaInput,
    table: z.string().optional().describe('Only foreign keys from or to this table; defaults to all'),
  },
  outputSchema: {
    relations: z.array(
      z.object({
        name: z.string(),
        schema: z.string(),
        table: z.string(),
        columns: z.array(z.string()),
        refSchema: z.string(),
        refTable: z.string(),
        refColumns: z.array(z.string()),
      }),
    ),
    complete: z.boolean(),
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  async handler({ connectionId, database, schema, table }) {
    return audited('list-relations', connectionId, async () => {
      const connection = await connectionOf(connectionId)
      const db = await databaseOf(connection, database)
      if (table === undefined) await schemaOf(connection, schema, db)
      else await tableOf(connection, schema, table, db)
      const relations = await dbCall(() =>
        workbench.introspect(sessionId(connection), { kind: 'foreignKeys', schema, table }, false, db),
      )
      const { items, complete } = limitList(relations)
      return structured({ relations: items, complete })
    })
  },
})
