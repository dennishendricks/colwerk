import { planWarnings } from '#core'

export default defineEventHandler(async (event) => {
  const { key, sql, params } = await readStatementBody(event)
  return { warnings: await dbCall(() => planWarnings(workbench, key, sql, params)) }
})
