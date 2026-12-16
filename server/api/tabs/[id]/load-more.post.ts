// The next rows of a truncated result, read on from the previous page or by running it again (Workbench.loadMore)
import { z } from 'zod'

export default defineEventHandler(async (event) => {
  const { tabId, connectionId, sql, offset, limit, seconds, db, params } = await readStatementBody(event, {
    offset: z.int({ error: 'offset must be a non-negative integer' }).min(0, 'offset must be a non-negative integer'),
  })
  return dbCall(() => workbench.loadMore(tabId, connectionId, sql, offset, limit, seconds, db, params))
})
