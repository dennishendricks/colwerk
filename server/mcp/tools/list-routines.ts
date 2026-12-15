// MCP tool list-routines: functions and procedures of a schema
import { limitList, MCP_LIST_ITEMS } from '#core'
import { z } from 'zod'
import { connectionInput, schemaInput } from '../../utils/mcp-inputs.ts'

export default defineMcpTool({
  name: 'list-routines',
  title: 'List routines',
  description: `Lists the functions and stored procedures of a schema.

WHEN TO USE: To find logic kept in the database. Use get-ddl for the source of a routine.
At most ${MCP_LIST_ITEMS} entries per call; "complete: false" means some were left out.`,
  inputSchema: { ...connectionInput, schema: schemaInput },
  outputSchema: {
    routines: z.array(z.object({ name: z.string(), kind: z.enum(['function', 'procedure']) })),
    complete: z.boolean(),
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  async handler({ connectionId, database, schema }) {
    return audited('list-routines', connectionId, async () => {
      const connection = await connectionOf(connectionId)
      const db = await databaseOf(connection, database)
      await schemaOf(connection, schema, db)
      const routines = await dbCall(() =>
        workbench.introspect(sessionId(connection), { kind: 'routines', schema }, false, db),
      )
      const { items, complete } = limitList(routines)
      return structured({ routines: items, complete })
    })
  },
})
