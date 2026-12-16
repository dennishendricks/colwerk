import { previewImport } from '#core'
import { z } from 'zod'

// Checked by parseSource (server/utils/imports.ts).
const previewBody = z.object({ source: z.unknown().optional() })

// Columns and the first rows of an import source.
export default defineEventHandler(async (event) => {
  const source = parseSource((await readBodyWith(event, previewBody)).source)
  return dbCall(async () => previewImport(workbench, source, await sourceDialect(source)))
})
