// MCP tool list-schemas: the schemas of a connection with their numbers of tables and views
import { engines, limitList, MCP_LIST_ITEMS } from '#core'
import { z } from 'zod'
import { connectionInput } from '../../utils/mcp-inputs.ts'

export default defineMcpTool({
  name: 'list-schemas',
  title: 'List schemas',
  description: `Lists the schemas of a connection with the number of tables and views in each.

WHEN TO USE: To get an overview of a database before looking for tables.
For MySQL/MariaDB a schema is a database: all of them are listed unless "database" names one.
At most ${MCP_LIST_ITEMS} entries per call; "complete: false" means some were left out.`,
  inputSchema: connectionInput,
  outputSchema: {
    schemas: z.array(z.object({ name: z.string(), tables: z.number(), views: z.number() })),
    complete: z.boolean(),
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  async handler({ connectionId, database }) {
    return audited('list-schemas', connectionId, async () => {
      const connection = await connectionOf(connectionId)
      const db = await databaseOf(connection, database)
      // MySQL lists every database as a schema: filter instead of switching.
      const mysql = engines[connection.dialect].capabilities.databasesAsSchemas
      let schemas = await dbCall(() =>
        workbench.introspect(sessionId(connection), { kind: 'schemas' }, false, mysql ? undefined : db),
      )
      if (mysql && database) schemas = schemas.filter((s) => s.name === database)
      // Tables are counted only for the schemas listed.
      const { items, complete } = limitList(schemas)
      return structured({
        complete,
        schemas: await Promise.all(
          items.map(async ({ name }) => {
            const tables = await dbCall(() =>
              workbench.introspect(
                sessionId(connection),
                { kind: 'tables', schema: name },
                false,
                mysql ? undefined : db,
              ),
            )
            return {
              name,
              tables: tables.filter((t) => t.kind === 'table').length,
              views: tables.filter((t) => t.kind !== 'table').length,
            }
          }),
        ),
      })
    })
  },
})
