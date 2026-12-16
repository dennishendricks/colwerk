import { z } from 'zod'

export default defineEventHandler(async (event) => {
  const { tabId, connectionId, sql, analyze, seconds, db, params } = await readStatementBody(event, {
    analyze: z.custom<boolean>().optional(),
  })
  return dbCall(() => workbench.explain(tabId, connectionId, sql, analyze === true, seconds, db, params))
})
