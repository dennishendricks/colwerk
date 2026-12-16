// MCP tool check-query: the plan check of the editor (full scans of large tables) for a read-only query
import { sqlDialect } from '#core'
import { z } from 'zod'
import { DEFAULT_SCAN_ROWS } from '../../../core/analysis/plan-check.ts'
import { planCheckDialects } from '../../../engines/index.ts'
import { connectionInput } from '../../utils/mcp-inputs.ts'

export default defineMcpTool({
  name: 'check-query',
  title: 'Check query',
  description: `Checks the execution plan of one read-only query (SELECT or WITH) for full scans of large tables,
without running it: the same check the editor runs before a statement. Lists each table the plan reads completely
with its estimated rows, if those reach the connection's threshold ("threshold").

WHEN TO USE: Before run-query on large tables, and after a timeout, to find the missing filter or index.
"supported: false" means the database has no plan check (only PostgreSQL, MySQL/MariaDB, SQL Server and ClickHouse).`,
  inputSchema: { ...connectionInput, sql: z.string().describe('One SELECT or WITH statement') },
  outputSchema: {
    supported: z.boolean(),
    threshold: z.number(),
    warnings: z.array(z.object({ table: z.string(), rows: z.number() })),
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  async handler({ connectionId, database, sql }) {
    return audited('check-query', connectionId, async () => {
      const connection = await connectionOf(connectionId)
      const db = await databaseOf(connection, database)
      await checkRead(connection, sql)
      const threshold = connection.scanRowThreshold ?? DEFAULT_SCAN_ROWS
      if (!planCheckDialects.includes(sqlDialect(connection.dialect))) {
        return structured({ supported: false, threshold, warnings: [] })
      }
      const warnings = await guarded(connection, db, (tabId, id) => workbench.planWarnings(tabId, id, sql, db))
      return structured({ supported: true, threshold, warnings: warnings.map(({ table, rows }) => ({ table, rows })) })
    })
  },
})
