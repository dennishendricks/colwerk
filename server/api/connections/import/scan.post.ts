import { AppError, findImportFile, importPaths, previewConnectionImport, readImport } from '#core'
import { z } from 'zod'

const scanBody = z.object({ source: importSourceField, path: absolutePath('path must be absolute').optional() })

// Reads the connections of a source's file without saving anything; `path` is the chosen file, else the default one.
export default defineEventHandler(async (event) => {
  const { source: known, path } = await readBodyWith(event, scanBody)
  return dbCall(async () => {
    const file = path ?? findImportFile(known)
    if (!file) {
      const missing = importPaths(known)[0]!
      throw new AppError('importNotFound', `File not found: ${missing}`, { params: { path: missing } })
    }
    return previewConnectionImport(await readImport(known, file), await store.list(), file)
  })
})
