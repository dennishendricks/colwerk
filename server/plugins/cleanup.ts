// Removes what a crashed or killed Colwerk left behind in the temporary folder: staging folders of Parquet exports
import { removeStaleExportDirs } from '#core'

export default defineNitroPlugin(() => {
  void removeStaleExportDirs().catch(() => {})
})
