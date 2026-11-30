// MCP tool compare-schemas: differences between two schemas and the script that aligns the target
import { compareSchemas, schemaCompareDialects } from '#core'
import { z } from 'zod'

export default defineMcpTool({
  name: 'compare-schemas',
  title: 'Compare schemas',
  description: `Compares the structure of two schemas of the same engine (PostgreSQL, MySQL/MariaDB or SQL Server), e.g.
staging and production: which tables, views, columns, constraints and indexes are only in the source ("added"), only
in the target ("removed") or different ("changed"). Returns the script that would make the target equal to the
source; it is not run.

WHEN TO USE: To find out how two databases or schemas differ. Hand the script to the user with open-query on the
target connection if they want to apply it; never run it yourself.`,
  inputSchema: {
    sourceConnectionId: z.string().describe('connectionId of the source from list-connections'),
    sourceDatabase: z.string().optional().describe("Database of the source; defaults to the connection's own"),
    sourceSchema: z.string().describe('Schema of the source from list-schemas'),
    targetConnectionId: z.string().describe('connectionId of the target from list-connections'),
    targetDatabase: z.string().optional().describe("Database of the target; defaults to the connection's own"),
    targetSchema: z.string().describe('Schema of the target from list-schemas'),
  },
  outputSchema: {
    differences: z.array(
      z.object({
        kind: z.enum(['table', 'view']),
        name: z.string(),
        status: z.enum(['added', 'removed', 'changed']),
        parts: z.array(
          z.object({
            part: z.enum(['column', 'constraint', 'index']),
            name: z.string(),
            status: z.enum(['added', 'removed', 'changed']),
          }),
        ),
      }),
    ),
    script: z.string(),
    skipped: z.array(z.string()),
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  async handler(input) {
    return audited('compare-schemas', input.sourceConnectionId, async () => {
      const [source, target] = await Promise.all([
        connectionOf(input.sourceConnectionId),
        connectionOf(input.targetConnectionId),
      ])
      const dialect = await compareDialect(source.id, target.id, schemaCompareDialects)
      const [sourceDb, targetDb] = await Promise.all([
        databaseOf(source, input.sourceDatabase),
        databaseOf(target, input.targetDatabase),
      ])
      await Promise.all([
        schemaOf(source, input.sourceSchema, sourceDb),
        schemaOf(target, input.targetSchema, targetDb),
      ])
      const result = await dbCall(() =>
        compareSchemas(
          workbench,
          dialect,
          { connectionId: sessionId(source), database: sourceDb, schema: input.sourceSchema },
          { connectionId: sessionId(target), database: targetDb, schema: input.targetSchema },
        ),
      )
      return structured({
        differences: result.objects
          .filter((o) => o.status !== 'same')
          .map((o) => ({
            kind: o.kind,
            name: o.name,
            status: o.status as 'added' | 'removed' | 'changed',
            parts: o.parts
              .filter((p) => p.status !== 'same')
              .map((p) => ({ ...p, status: p.status as 'added' | 'removed' | 'changed' })),
          })),
        script: result.script,
        skipped: result.skipped,
      })
    })
  },
})
