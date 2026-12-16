import { limitResult } from '#core'

export default defineEventHandler(async (event) => {
  const { tabId, connectionId, sql, limit, seconds, db, params } = await readStatementBody(event)
  // The statement would otherwise run to its end after a reload.
  onClientGone(event, () => workbench.cancel(tabId).catch(() => {}))
  // Bounded for the editor: long cells cut, rows past the budget of a run left out (core/session/result-limits.ts).
  return withHistory(connectionId, sql, async () =>
    limitResult(
      workbench.cells,
      tabId,
      await dbCall(() => workbench.execute(tabId, connectionId, sql, limit, seconds, db, params)),
    ),
  )
})
