// Removes what a crashed or killed Colwerk left behind: staging folders of Parquet exports in the temporary folder and
// the `.part` files of exports and data compare scripts next to their targets
import { removeLeftPartFiles, removeStaleExportDirs } from '#core'

export default defineNitroPlugin(() => {
  void removeStaleExportDirs().catch(() => {})
  void removeLeftPartFiles().catch(() => {})
})
