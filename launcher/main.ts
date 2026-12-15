// Entry point of `colwerk-server`, the Bun single-file executable built by scripts/package.ts: the sidecar of the
// desktop app (src-tauri) and, on its own, the self-hosted binary of `bun run compile`.
//
// Starts the server on 127.0.0.1 with a fresh session token and prints its URL once it listens. The desktop app
// reads that line and opens the URL in its window; standalone, the URL opens in the default browser. With the
// argument `mcp` it runs the stdio bridge for MCP clients instead (see mcp-bridge.ts).
import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import process from 'node:process'
import { mcpToken } from '../core/mcp/token.ts'
import {
  appUrl,
  claimInstanceOrExit,
  createToken,
  onExit,
  openInBrowser,
  removeInstance,
  removeOpenFile,
  writeInstance,
} from './common.ts'
import { duckdbGlobals } from './native.ts'

if (process.argv[2] === 'mcp') {
  await (await import('./mcp-bridge.ts')).runBridge()
  process.exit(0)
}

const desktop = process.env.COLWERK_DESKTOP === '1'
// Before anything reads or writes the data directory, including the MCP token created below.
claimInstanceOrExit()

const token = createToken()
process.env.COLWERK_TOKEN = token

// DuckDB's native addon is embedded and unpacked into the data directory at the first start of a build (native.ts),
// in the background; DuckDB's first use waits for it. scripts/package.ts defines its version and platform and
// resolves the import of the archive; without them (running from source) the addon comes from node_modules.
declare const COLWERK_DUCKDB: string | undefined
if (typeof COLWERK_DUCKDB !== 'undefined') {
  // @ts-expect-error -- the module only exists in the bundler's resolution
  const { default: file } = (await import('colwerk:duckdb-archive')) as { default: string }
  const globals = duckdbGlobals(JSON.parse(COLWERK_DUCKDB), file)
  Object.assign(globalThis, globals)
  // A failure is reported again on DuckDB's first use, which retries.
  globals.colwerkDuckdb.install().catch((e) => console.error(`DuckDB not unpacked: ${(e as Error).message}`))
}

// Dynamic import so the environment above is set before Nitro reads it. scripts/package.ts resolves this path
// to the Nitro build (preset `node-listener`).
// @ts-expect-error -- the path only exists after the bundler's resolution
const { listener } = (await import('../server/index.mjs')) as { listener: RequestListener }
const server = createServer(listener)
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
const { port } = server.address() as AddressInfo
// For the MCP bridge's challenge (server/routes/mcp-proof.get.ts).
process.env.COLWERK_PORT = String(port)

// The MCP endpoint answers 401 until the token is read; the middleware reads the variable per request.
mcpToken({ create: true }).then(
  (t) => (process.env.COLWERK_MCP_TOKEN = t!),
  (e) => console.error(`MCP not available: ${(e as Error).message}`),
)
writeInstance(port)
// Cancels running statements and exports and closes every session (server/plugins/shutdown.ts).
const end = onExit(
  () => {
    removeInstance()
    if (!desktop) removeOpenFile()
  },
  () => (globalThis as { colwerkShutdown?: () => Promise<unknown> }).colwerkShutdown?.() ?? Promise.resolve(),
)
// Set by the desktop app, which keeps the sidecar's stdin open for as long as it runs: once it closes (the app
// quit or crashed), the server ends too. Read from here on only; a close before is noticed now.
if (desktop) process.stdin.on('close', () => end(0)).resume()

const url = appUrl(port, token)
console.log(`\n  Colwerk: ${url}\n`)
// Without a browser opener (e.g. headless server) the URL printed above is enough.
if (!desktop) openInBrowser(url)
