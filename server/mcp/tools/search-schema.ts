// MCP tool search-schema: tables and columns by name or comment across the schemas of a database
import { maskMethodOf, type TableInfo } from '#core'
import { z } from 'zod'
import { connectionInput } from '../../utils/mcp-inputs.ts'

/** Tables whose columns are read per call; larger databases are searched in part (see `complete`). */
const MAX_TABLES = 500

export default defineMcpTool({
  name: 'search-schema',
  title: 'Search schema',
  description: `Finds tables, views and columns whose name or comment contains a text, across all schemas of a
database (or one schema).

WHEN TO USE: To find where something is stored ("customer number", "invoice date") without listing every schema and
describing every table. Use describe-table on the hits for their full structure.
Tables are listed with the columns that match; a table whose own name or comment matches is listed with
\`matched: true\`. Columns of at most ${MAX_TABLES} tables are searched per call; "complete: false" means some were
skipped, so narrow the search down with "schema".`,
  inputSchema: {
    ...connectionInput,
    text: z.string().min(1).describe('Text to find in names and comments (case-insensitive)'),
    schema: z.string().optional().describe('Only this schema from list-schemas; defaults to all'),
  },
  outputSchema: {
    tables: z.array(
      z.object({
        schema: z.string(),
        table: z.string(),
        type: z.enum(['table', 'view', 'materialized view']),
        comment: z.string().nullable(),
        matched: z.boolean(),
        columns: z.array(
          z.object({
            name: z.string(),
            type: z.string(),
            comment: z.string().nullable(),
            masked: z.literal(true).optional(),
          }),
        ),
      }),
    ),
    complete: z.boolean(),
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  async handler({ connectionId, database, text, schema }) {
    return audited('search-schema', connectionId, async () => {
      const connection = await connectionOf(connectionId)
      const db = await databaseOf(connection, database)
      const needle = text.toLowerCase()
      const hit = (value: string | null) => !!value?.toLowerCase().includes(needle)
      let schemas: string[]
      if (schema !== undefined) {
        await schemaOf(connection, schema, db)
        schemas = [schema]
      } else {
        const all = await dbCall(() => workbench.introspect(sessionId(connection), { kind: 'schemas' }, false, db))
        schemas = all.map((s) => s.name)
      }
      const tables: TableInfo[] = []
      for (const name of schemas) {
        const found = await dbCall(() =>
          workbench.introspect(sessionId(connection), { kind: 'tables', schema: name }, false, db),
        )
        tables.push(...found.map((t) => ({ ...t, schema: name })))
      }
      // The metadata session runs one request at a time, so the columns are read one table after the other.
      const results = []
      for (const t of tables.slice(0, MAX_TABLES)) {
        const columns = await dbCall(() =>
          workbench.introspect(sessionId(connection), { kind: 'columns', schema: t.schema, table: t.name }, false, db),
        )
        const matching = columns.filter((c) => hit(c.name) || hit(c.comment))
        const matched = hit(t.name) || hit(t.comment)
        if (!matched && !matching.length) continue
        const masking = masksMcp(connection)
          ? await maskOptions(connection, { schema: t.schema, table: t.name })
          : undefined
        results.push({
          schema: t.schema,
          table: t.name,
          type: t.kind,
          comment: t.comment,
          matched,
          columns: matching.map((c) => ({
            name: c.name,
            type: c.type,
            comment: c.comment,
            ...(masking && maskMethodOf(c.name, masking) && { masked: true as const }),
          })),
        })
      }
      // Tables beyond the limit are still found by their own name or comment.
      for (const t of tables.slice(MAX_TABLES)) {
        if (hit(t.name) || hit(t.comment)) {
          results.push({
            schema: t.schema,
            table: t.name,
            type: t.kind,
            comment: t.comment,
            matched: true,
            columns: [],
          })
        }
      }
      return structured({ tables: results, complete: tables.length <= MAX_TABLES })
    })
  },
})
