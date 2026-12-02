// MCP tool describe-table: columns, keys, indexes and comments of up to 20 tables, with masked columns flagged
import { maskMethodOf } from '#core'
import { z } from 'zod'
import { connectionInput, schemaInput } from '../../utils/mcp-inputs.ts'

const MAX_TABLES = 20

export default defineMcpTool({
  name: 'describe-table',
  title: 'Describe tables',
  description: `Describes the structure of one or more tables or views of a schema: columns with data type, nullability,
primary key, foreign keys (target schema, table and column), indexes and comments; the table's indexes with key
columns, uniqueness and primary flag; plus partitioning and clustering if present. Columns with \`masked: true\` hold
personal data: run-query refuses queries naming them.

WHEN TO USE: Before writing a query against tables, to get column names, types and join paths right.
Pass all tables a query needs at once (up to ${MAX_TABLES}).`,
  inputSchema: {
    ...connectionInput,
    schema: schemaInput,
    tables: z
      .array(z.string())
      .min(1)
      .max(MAX_TABLES)
      .describe(`Table or view names from list-tables (1-${MAX_TABLES})`),
  },
  outputSchema: {
    schema: z.string(),
    tables: z.array(
      z.object({
        table: z.string(),
        type: z.enum(['table', 'view', 'materialized view']),
        rowEstimate: z.number().nullable(),
        comment: z.string().nullable(),
        partitioning: z.string().nullable(),
        clustering: z.string().nullable(),
        columns: z.array(
          z.object({
            name: z.string(),
            type: z.string(),
            nullable: z.boolean(),
            primaryKey: z.boolean(),
            references: z.object({ schema: z.string(), table: z.string(), column: z.string() }).nullable(),
            indexes: z.array(z.string()),
            comment: z.string().nullable(),
            masked: z.literal(true).optional(),
          }),
        ),
        indexes: z.array(
          z.object({ name: z.string(), columns: z.array(z.string()), unique: z.boolean(), primary: z.boolean() }),
        ),
      }),
    ),
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  async handler({ connectionId, database, schema, tables }) {
    return audited('describe-table', connectionId, async () => {
      const connection = await connectionOf(connectionId)
      const db = await databaseOf(connection, database)
      const described = await Promise.all(
        [...new Set(tables)].map(async (table) => {
          const info = await tableOf(connection, schema, table, db)
          const [columns, indexes] = await Promise.all([
            dbCall(() => workbench.introspect(sessionId(connection), { kind: 'columns', schema, table }, false, db)),
            dbCall(() => workbench.introspect(sessionId(connection), { kind: 'indexes', schema, table }, false, db)),
          ])
          const masking = masksMcp(connection) ? await maskOptions(connection, { schema, table }) : undefined
          return {
            table,
            type: info.kind,
            rowEstimate: info.rowEstimate,
            comment: info.comment,
            partitioning: info.partitioning,
            clustering: info.clustering,
            columns: columns.map((c) => ({
              name: c.name,
              type: c.type,
              nullable: c.nullable,
              primaryKey: c.primaryKey,
              references: c.references ?? null,
              indexes: c.indexes,
              comment: c.comment,
              ...(masking && maskMethodOf(c.name, masking) && { masked: true as const }),
            })),
            indexes,
          }
        }),
      )
      return structured({ schema, tables: described })
    })
  },
})
