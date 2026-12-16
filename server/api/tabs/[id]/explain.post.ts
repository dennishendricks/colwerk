import { explain } from '#core'
import { z } from 'zod'

export default defineEventHandler(async (event) => {
  const { key, sql, analyze, seconds, params } = await readStatementBody(event, {
    analyze: z.custom<boolean>().optional(),
  })
  return dbCall(() => explain(workbench, key, sql, analyze === true, seconds, params))
})
