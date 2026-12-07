// MCP tool run-query: runs one read-only SELECT in a rolled-back transaction, with timeout, row limit and masking
import { z } from 'zod'
import { connectionInput } from '../../utils/mcp-inputs.ts'

export default defineMcpTool({
  name: 'run-query',
  title: 'Run query',
  description: `Runs one read-only SQL query (SELECT or WITH) and returns the rows of its result.

WHEN TO USE: To answer questions from the data.
Only a single SELECT/WITH statement is accepted; it runs in a transaction that is rolled back.
The server enforces a statement timeout of 30 s and the row limit, cuts cells over 100,000 characters and answers over 1 MB.
When the connection masks PII, queries naming columns marked \`masked\` in describe-table are refused, and
matching result columns are masked; work with the other columns (keys, counts without those columns). On large tables filter and aggregate
in SQL instead of fetching raw rows; call check-query first for queries on large tables. Write SQL in the
connection's dialect (see list-connections). Values follow one model: BIGINT and DECIMAL as strings, timestamps as
ISO 8601, binary as 0x hex.
WHEN NOT TO USE: When the user wants to see, edit or run the query themselves; use open-query.`,
  inputSchema: {
    ...connectionInput,
    sql: z.string().describe('One SELECT or WITH statement'),
    limit: z.number().int().min(1).max(1000).default(100).describe('Maximum number of rows returned (1-1000)'),
  },
  outputSchema: {
    columns: z.array(z.object({ name: z.string(), type: z.string() }).loose()),
    rows: z.array(z.array(z.unknown())),
    rowCount: z.number(),
    durationMs: z.number(),
    truncated: z.boolean(),
    note: z.string().optional(),
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  async handler({ connectionId, database, sql, limit }) {
    return audited('run-query', connectionId, async () => {
      const connection = await connectionOf(connectionId)
      const result = await readQuery(connection, sql, limit, { database: await databaseOf(connection, database) })
      const set = result.resultSets[0]
      return structured({
        columns: set?.columns ?? [],
        rows: set?.rows ?? [],
        rowCount: set?.rows.length ?? 0,
        durationMs: Math.round(result.durationMs),
        truncated: set?.truncated ?? false,
        ...(set?.truncated && {
          note: result.sizeLimited
            ? 'The result exceeds the size limit of an answer (1 MB) and was cut off. Select fewer or shorter columns, or narrow it down.'
            : `The result has more than ${limit} rows and was cut off. Narrow it down with filters or aggregations.`,
        }),
      })
    })
  },
})
