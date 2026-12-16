import { dryRun } from '#core'

export default defineEventHandler(async (event) => {
  const { key, sql, seconds, params } = await readStatementBody(event)
  return dbCall(() => dryRun(workbench, key, sql, seconds, params))
})
