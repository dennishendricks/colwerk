// Gives the launcher a way to end gracefully: cancels running statements and exports and closes every session
import { abortExports } from '#core'

export default defineNitroPlugin(() => {
  // Called by launcher/main.ts on Ctrl+C, SIGTERM, SIGHUP and when the desktop app quits, within a time limit.
  ;(globalThis as { colwerkShutdown?: () => Promise<unknown> }).colwerkShutdown = () =>
    Promise.all([abortExports(), workbench.closeAll()])
})
