import { databaseField, engines, type ImportPlan, runImport, sqlDialect } from '#core'
import { z } from 'zod'

const targetRequired = 'target requires connectionId, schema and table'
const planRequired = 'columns, keys and strategy are required'
const startBody = z.object({
  // Checked by parseSource (server/utils/imports.ts).
  source: z.unknown().optional(),
  target: z.object(
    {
      connectionId: z.string({ error: targetRequired }),
      database: databaseField,
      schema: z.string({ error: targetRequired }),
      table: z.string({ error: targetRequired }).min(1, targetRequired),
      create: z.string({ error: 'create must be a string' }).optional(),
    },
    { error: targetRequired },
  ),
  columns: z.array(z.object({ source: z.number(), name: z.string(), type: z.string() }), { error: planRequired }),
  keys: z.array(z.string(), { error: planRequired }),
  strategy: z.enum(['append', 'truncate', 'upsert'], { error: planRequired }),
  batchSize: z.custom<number>().optional(),
  onError: z.custom<ImportPlan['onError']>().optional(),
  atomic: z.custom<boolean>().optional(),
})

// Answers with the summary once the import is done; the progress is reported by GET /api/imports/<id>. May run
// long, like exports.
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const body = await readBodyWith(event, startBody)
  const source = parseSource(body.source)
  const { connectionId, database, schema, table, create } = body.target
  const config = await store.get(connectionId)
  if (!engines[config.dialect].capabilities.supportsImport || config.readOnly) {
    throw createError({ statusCode: 400, message: 'Invalid import target', data: { key: 'importTargetInvalid' } })
  }
  const plan: ImportPlan = {
    source,
    sourceDialect: await sourceDialect(source),
    target: {
      connectionId,
      database,
      schema,
      table,
      dialect: sqlDialect(config.dialect),
      create,
    },
    columns: body.columns,
    strategy: body.strategy,
    keys: body.keys,
    batchSize: Math.min(10_000, Math.max(1, Math.floor(Number(body.batchSize)) || 500)),
    onError: body.onError === 'skip' && body.atomic !== true ? 'skip' : 'stop',
    atomic: body.atomic === true,
  }
  const job = startJob(id)
  try {
    return await dbCall(() => runImport(workbench, id, plan, job.progress, job.abort.signal))
  } finally {
    finishJob(id)
  }
})
