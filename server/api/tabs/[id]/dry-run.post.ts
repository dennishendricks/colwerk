export default defineEventHandler(async (event) => {
  const { tabId, connectionId, sql, seconds, db, params } = await readStatementBody(event)
  return dbCall(() => workbench.dryRun(tabId, connectionId, sql, seconds, db, params))
})
