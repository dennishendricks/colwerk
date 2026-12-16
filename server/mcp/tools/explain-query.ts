// MCP tool explain-query: execution plan of a read-only query, without running it
import { QUERY_TIMEOUT_SECONDS } from '#core'
import { z } from 'zod'
import { connectionInput } from '../../utils/mcp-inputs.ts'

/** Plans beyond this length (large Showplan XML or JSON) are cut off. */
const MAX_PLAN_LENGTH = 50_000

export default defineMcpTool({
  name: 'explain-query',
  title: 'Explain query',
  description: `Returns the execution plan of one read-only query (SELECT or WITH) without running it (EXPLAIN, never
ANALYZE). On SQL Server the plan is Showplan XML (\`format: 'showplan'\`), on PostgreSQL and MySQL/MariaDB the JSON of
EXPLAIN (\`format: 'postgres'\` or \`'mysql'\`), elsewhere the database's text plan.

WHEN TO USE: To see how the database would run a query (indexes used, joins, estimated rows) and improve it before
running it with run-query or handing it over with open-query. The same checks as for run-query apply.`,
  inputSchema: { ...connectionInput, sql: z.string().describe('One SELECT or WITH statement') },
  outputSchema: {
    plan: z.string(),
    format: z.enum(['text', 'showplan', 'postgres', 'mysql']),
    truncated: z.boolean(),
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  async handler({ connectionId, database, sql }) {
    return audited('explain-query', connectionId, async () => {
      const connection = await connectionOf(connectionId)
      const db = await databaseOf(connection, database)
      await checkRead(connection, sql)
      const { plan, format } = await guarded(connection, db, (tabId, id) =>
        workbench.explain(tabId, id, sql, false, QUERY_TIMEOUT_SECONDS, db),
      )
      return structured({
        plan: plan.slice(0, MAX_PLAN_LENGTH),
        format: format ?? 'text',
        truncated: plan.length > MAX_PLAN_LENGTH,
      })
    })
  },
})
