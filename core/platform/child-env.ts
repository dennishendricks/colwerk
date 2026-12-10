// Environment for child processes (CLIs, dialogs, the browser): the server's own without its tokens
import process from 'node:process'

// Used by the launcher, outside the server bundle: no imports.
export function childEnv(extra?: Record<string, string>): Record<string, string | undefined> {
  const env = { ...process.env, ...extra }
  delete env.COLWERK_TOKEN
  delete env.COLWERK_MCP_TOKEN
  return env
}
