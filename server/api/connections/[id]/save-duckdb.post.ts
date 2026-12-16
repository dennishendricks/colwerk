// Saves the tables and views of a files connection as tables of a DuckDB file; answers with the number of tables.
import { engines, saveToDuckdb } from '#core'
import { z } from 'zod'

const saveBody = z.object({ path: absolutePath() })

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const { path } = await readBodyWith(event, saveBody)
  if (!engines[(await store.get(id)).dialect].capabilities.saveToDuckdb) {
    throw createError({ statusCode: 400, message: 'The connection cannot be saved to a DuckDB file' })
  }
  return { tables: await dbCall(() => saveToDuckdb(workbench, id, path)) }
})
