export default defineEventHandler(async (event) => {
  const { tabId, connectionId, sql, db, params } = await readStatementBody(event)
  return { warnings: await dbCall(() => workbench.planWarnings(tabId, connectionId, sql, db, params)) }
})
