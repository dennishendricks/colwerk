import { applyEdits, databaseField, timeoutField } from '#core'
import { z } from 'zod'

const MAX_STATEMENTS = 10_000
const required = 'connectionId and statements are required'

const editBody = z.object({
  connectionId: z.string({ error: required }),
  database: databaseField,
  statements: z
    .array(
      z.string({ error: required }).refine((s) => s.trim() !== '', required),
      { error: required },
    )
    .min(1, required)
    .max(MAX_STATEMENTS, required),
  timeout: timeoutField,
})

export default defineEventHandler(async (event) => {
  const tabId = getRouterParam(event, 'id')!
  const { connectionId, database, statements, timeout } = await readBodyWith(event, editBody)
  const sql = statements.map((s) => `${s};`).join('\n')
  return withHistory(connectionId, sql, () =>
    dbCall(() => applyEdits(workbench, { connectionId, database, owner: tabId }, statements, timeout)),
  )
})
