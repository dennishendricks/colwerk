// The next rows of a truncated result, read on from the previous page or by running it again (Workbench.loadMore)
import { z } from 'zod'

export default defineEventHandler(async (event) => {
  const { key, sql, offset, limit, seconds, params } = await readStatementBody(event, {
    offset: z.int({ error: 'offset must be a non-negative integer' }).min(0, 'offset must be a non-negative integer'),
  })
  return dbCall(() => workbench.loadMore(key, sql, offset, limit, seconds, params))
})
