import { compareSchemas, schemaCompareDialects } from '#core'
import { z } from 'zod'

// The sides are checked by server/utils/compare.ts.
const schemaBody = z.object({ source: z.unknown().optional(), target: z.unknown().optional() })

export default defineEventHandler(async (event) => {
  const body = await readBodyWith(event, schemaBody)
  const source = parseSchemaRef(body.source)
  const target = parseSchemaRef(body.target)
  const dialect = await compareDialect(source.connectionId, target.connectionId, schemaCompareDialects)
  return dbCall(() => compareSchemas(workbench, dialect, source, target))
})
