// Saves the tables and views of a files connection as tables of a DuckDB file; answers with the number of tables.
import { isAbsolute } from 'node:path'
import { engines, saveToDuckdb } from '#core'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const { path } = await readBody<{ path?: unknown }>(event)
  if (typeof path !== 'string' || !isAbsolute(path)) {
    throw createError({ statusCode: 400, message: 'path must be an absolute path' })
  }
  if (!engines[(await store.get(id)).dialect].capabilities.saveToDuckdb) {
    throw createError({ statusCode: 400, message: 'The connection cannot be saved to a DuckDB file' })
  }
  return { tables: await dbCall(() => saveToDuckdb(workbench, id, path)) }
})
