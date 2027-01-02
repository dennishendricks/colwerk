import { spawn } from 'node:child_process'
import { linkSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { uptime } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { childEnv } from '../core/platform/child-env.ts'
import { defaultDataDir } from '../core/data/dir.ts'

export function createToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Reserves a random free port on 127.0.0.1 (for the Nuxt dev server, which takes a port number). */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
      .once('error', reject)
      .listen(0, '127.0.0.1', () => {
        const { port } = server.address() as { port: number }
        server.close(() => resolve(port))
      })
  })
}

/** The token travels in the URL fragment, which is never sent to the server or written to access logs. */
export function appUrl(port: number, token: string): string {
  return `http://127.0.0.1:${port}/#token=${token}`
}

// Like Jupyter: the browser opens a file (mode 0600) that redirects to the URL, so the token never appears in the
// arguments of a process, which every user of the machine can see.
const openFile = () => join(defaultDataDir(), 'open.html')

/** Opens `url` in the default browser; on Windows it passes through `cmd`, so the path must not contain `&`, `^` etc. */
export function openInBrowser(url: string): void {
  const file = openFile()
  mkdirSync(defaultDataDir(), { recursive: true })
  // Removed first: `mode` only applies to a new file.
  rmSync(file, { force: true })
  writeFileSync(
    file,
    `<!DOCTYPE html><meta http-equiv="refresh" content="0;url=${url}"><a href="${url}">Open Colwerk</a>\n`,
    { mode: 0o600 },
  )
  const [cmd, ...args] =
    process.platform === 'darwin'
      ? ['open', file]
      : process.platform === 'win32'
        ? ['cmd', '/c', 'start', '', file]
        : ['xdg-open', file]
  // No browser opener available (e.g. headless server): the printed URL is enough.
  spawn(cmd!, args, { stdio: 'ignore', detached: true, windowsHide: true, env: childEnv() })
    .on('error', () => {})
    .unref()
}

/** Removes the file of `openInBrowser`, which holds the token. */
export function removeOpenFile(): void {
  rmSync(openFile(), { force: true })
}

// `instance.json` in the data directory tells the MCP bridge (`colwerk-server mcp`) the port of the running
// app. Not secret: requests also need the MCP token. Its pid locks the data directory for one server: two would
// overwrite each other's changes to connections, tabs and history.
const instanceFile = () => join(defaultDataDir(), 'instance.json')
const tempFile = () => `${instanceFile()}.${process.pid}.tmp`

/** Exit code of a server refused because another one uses the data directory (src-tauri/src/server.rs). */
export const ALREADY_RUNNING = 3

/** Whether a process with this pid runs; EPERM: it runs under another user. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

// How far the clock may have been corrected since a file was written: the boot time follows it, the file's time not.
const BOOT_TOLERANCE_MS = 60_000

/** Whether `instance.json` was written before the last boot: its process has ended, whoever has its pid now. */
function fromBeforeBoot(): boolean {
  const written = statSync(instanceFile(), { throwIfNoEntry: false })?.mtimeMs
  return written !== undefined && written < Date.now() - uptime() * 1000 - BOOT_TOLERANCE_MS
}

/**
 * Claims the data directory for this process by creating `instance.json` with its pid. Returns the pid of another
 * running process that holds it; a file left by a process that ended, or from before the last boot, is taken over.
 */
export function claimInstance(): number | undefined {
  mkdirSync(defaultDataDir(), { recursive: true })
  for (;;) {
    // Written first and linked into place, so no other process ever reads the file half written.
    writeFileSync(tempFile(), JSON.stringify({ pid: process.pid }))
    try {
      linkSync(tempFile(), instanceFile())
      return undefined
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
    } finally {
      rmSync(tempFile(), { force: true })
    }
    const pid = readInstance()?.pid
    if (pid && pid !== process.pid && !fromBeforeBoot() && alive(pid)) return pid
    rmSync(instanceFile(), { force: true })
  }
}

/** Claims the data directory (`claimInstance`), or ends the process with a message saying which one holds it. */
export function claimInstanceOrExit(): void {
  const pid = claimInstance()
  if (!pid) return
  console.error(
    `Colwerk is already running with the data directory ${defaultDataDir()} (process ${pid}). Quit it first, or ` +
      `set COLWERK_DATA_DIR to use another data directory. If no Colwerk runs, remove ${instanceFile()}.`,
  )
  process.exit(ALREADY_RUNNING)
}

/** Adds the port to the file of `claimInstance`. */
export function writeInstance(port: number): void {
  writeFileSync(tempFile(), JSON.stringify({ pid: process.pid, port }))
  renameSync(tempFile(), instanceFile())
}

export function readInstance(): { pid?: number; port?: number } | undefined {
  try {
    return JSON.parse(readFileSync(instanceFile(), 'utf8'))
  } catch {
    return undefined
  }
}

/** Removes the file unless another instance has taken it over meanwhile. */
export function removeInstance(): void {
  if (readInstance()?.pid === process.pid) rmSync(instanceFile(), { force: true })
}

/** Time `shutdown` of `onExit` may take before the process exits anyway. */
export const SHUTDOWN_MS = 3_000

/**
 * Runs `cleanup` when the process ends. On Ctrl+C, SIGTERM, SIGHUP (terminal closed) or a call of the returned
 * function, `shutdown` runs first, for at most SHUTDOWN_MS.
 */
export function onExit(cleanup: () => void, shutdown?: () => Promise<unknown>): (code: number) => void {
  let ending = false
  const end = async (code: number) => {
    if (ending) return
    ending = true
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
      shutdown?.().catch(() => {}),
      new Promise((resolve) => (timer = setTimeout(resolve, SHUTDOWN_MS))),
    ])
    clearTimeout(timer)
    process.exit(code)
  }
  process.on('exit', cleanup)
  process.on('SIGINT', () => end(130))
  process.on('SIGTERM', () => end(143))
  process.on('SIGHUP', () => end(129))
  return end
}
