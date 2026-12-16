import { compareData, dataCompareDialects } from '#core'
import { z } from 'zod'

// The sides, keys and path are checked by server/utils/compare.ts.
const dataBody = z.object({
  id: z.string({ error: 'id is required' }).min(1, 'id is required'),
  source: z.unknown().optional(),
  target: z.unknown().optional(),
  keys: z.unknown().optional(),
  path: z.unknown().optional(),
})

// Answers when the comparison is finished; `/api/compare/<id>/cancel` stops it.
export default defineEventHandler(async (event) => {
  const body = await readBodyWith(event, dataBody)
  const source = parseTableRef(body.source)
  const target = parseTableRef(body.target)
  const request = { id: body.id, source, target, keys: parseKeys(body.keys), path: parsePath(body.path) }
  const dialect = await compareDialect(source.connectionId, target.connectionId, dataCompareDialects)
  const controller = new AbortController()
  runningCompares.set(request.id, controller)
  try {
    return await dbCall(() => compareData(workbench, dialect, request, controller.signal))
  } finally {
    runningCompares.delete(request.id)
  }
})
