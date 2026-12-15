// MCP tool get-ddl: source of a table, view or routine
import { limitText, MCP_ANSWER_CHARS } from '#core'
import { z } from 'zod'
import { connectionInput, schemaInput } from '../../utils/mcp-inputs.ts'

export default defineMcpTool({
  name: 'get-ddl',
  title: 'Get DDL',
  description: `Returns the source (DDL) of a table, view or routine: CREATE TABLE, the query of a view, or the body of
a function or procedure (all overloads of the name).

WHEN TO USE: To understand what a view computes or what a routine does, or to see constraints and defaults as the
database defines them.
A source longer than ${MCP_ANSWER_CHARS} characters is cut ("complete: false").`,
  inputSchema: {
    ...connectionInput,
    schema: schemaInput,
    name: z.string().describe('Name from list-tables or list-routines'),
    object: z.enum(['table', 'view', 'routine']).describe('Kind of object (view also for a materialized view)'),
  },
  outputSchema: { ddl: z.string(), complete: z.boolean() },
  annotations: { readOnlyHint: true, openWorldHint: false },
  async handler({ connectionId, database, schema, name, object }) {
    return audited('get-ddl', connectionId, async () => {
      const connection = await connectionOf(connectionId)
      const db = await databaseOf(connection, database)
      if (object === 'routine') await schemaOf(connection, schema, db)
      else await tableOf(connection, schema, name, db)
      const ddl = await dbCall(() =>
        workbench.introspect(sessionId(connection), { kind: 'ddl', schema, name, object }, false, db),
      )
      const { text, complete } = limitText(ddl)
      return structured({ ddl: text, complete })
    })
  },
})
