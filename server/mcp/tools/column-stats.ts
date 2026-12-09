// MCP tool column-stats: NULL share, distinct values, min/max and most frequent values of a table's columns, from the catalog statistics or a small sample
import { type CellValue, maskMethodOf } from '#core'
import { z } from 'zod'
import { connectionInput, schemaInput } from '../../utils/mcp-inputs.ts'

const VALUE_CHARS = 200
const short = (v: CellValue): CellValue =>
  typeof v === 'string' && v.length > VALUE_CHARS ? `${v.slice(0, VALUE_CHARS)}…` : v

export default defineMcpTool({
  name: 'column-stats',
  title: 'Column statistics',
  description: `Returns statistics of every column of a table or materialized view: share of NULL values, number of
distinct values, minimum, maximum and the most frequent values with their share of the rows.

WHEN TO USE: To get an overview of a table's data before writing queries (value ranges, codes, how selective a
filter is, which columns are mostly empty), without reading the whole table.
Values come from the optimizer statistics in the catalog (\`source: catalog\`, estimates that may be outdated, see
analyzedAt) or, for columns without them, from a sample of at most a few thousand rows (\`source: sample\`: distinct
counts only the values in the sample; \`mixed\`: both). The tool never reads the whole table and never gathers
statistics. Masked columns (personal data) have no values: min, max and top are left out.
WHEN NOT TO USE: For exact counts or aggregates; use run-query.`,
  inputSchema: {
    ...connectionInput,
    schema: schemaInput,
    table: z.string().describe('Table or materialized view name from list-tables'),
  },
  outputSchema: {
    rowEstimate: z.number().nullable(),
    analyzedAt: z.string().nullable(),
    sampleRows: z.number().nullable(),
    columns: z.array(
      z.object({
        name: z.string(),
        type: z.string(),
        source: z.enum(['catalog', 'sample', 'mixed']),
        nullFraction: z.number().nullable(),
        distinct: z.number().nullable(),
        masked: z.boolean(),
        min: z.unknown().optional(),
        max: z.unknown().optional(),
        top: z.array(z.object({ value: z.unknown(), fraction: z.number() })).optional(),
      }),
    ),
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  async handler({ connectionId, database, schema, table }) {
    return audited('column-stats', connectionId, async () => {
      const connection = await connectionOf(connectionId)
      const db = await databaseOf(connection, database)
      await tableOf(connection, schema, table, db)
      const stats = await dbCall(() => workbench.tableStats(sessionId(connection), schema, table, db))
      const masking = masksMcp(connection) ? await maskOptions(connection, { schema, table }) : undefined
      return structured({
        rowEstimate: stats.rows,
        analyzedAt: stats.analyzedAt,
        sampleRows: stats.sample?.rows ?? null,
        columns: stats.columns.map(({ min, max, top, ...c }) => {
          const masked = !!masking && !!maskMethodOf(c.name, masking)
          return masked
            ? { ...c, masked }
            : {
                ...c,
                masked,
                min: short(min),
                max: short(max),
                top: top.map((t) => ({ value: short(t.value), fraction: t.fraction })),
              }
        }),
      })
    })
  },
})
