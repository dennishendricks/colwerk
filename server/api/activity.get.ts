// Work that quitting would end: open transactions of the tab sessions and running exports and imports, so the app
// asks before it quits.
import { runningExports } from '#core'

export default defineEventHandler(() => ({
  transactions: workbench.openTransactions(),
  exports: runningExports(),
  imports: runningImports(),
}))
