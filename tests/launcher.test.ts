// The launcher's lock on the data directory (instance.json) and its shutdown on signals (launcher/common.ts)
import { afterAll, beforeAll, test } from 'bun:test'
import { readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { uptime } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { assert, assertEquals } from './assert.ts'
import { claimInstance, readInstance, removeInstance, writeInstance } from '../launcher/common.ts'
import { tempDir } from './helpers.ts'

let dataDir: string
const previous = process.env.COLWERK_DATA_DIR

beforeAll(async () => {
  dataDir = await tempDir()
  process.env.COLWERK_DATA_DIR = dataDir
})

afterAll(async () => {
  if (previous === undefined) delete process.env.COLWERK_DATA_DIR
  else process.env.COLWERK_DATA_DIR = previous
  await rm(dataDir, { recursive: true, force: true })
})

const file = () => join(dataDir, 'instance.json')

test('the data directory is claimed, the port added and the file removed by its owner only', async () => {
  assertEquals(claimInstance(), undefined)
  assertEquals(readInstance(), { pid: process.pid })
  writeInstance(1234)
  assertEquals(readInstance(), { pid: process.pid, port: 1234 })
  removeInstance()
  assertEquals(readInstance(), undefined)

  await writeFile(file(), JSON.stringify({ pid: process.ppid, port: 1 }))
  removeInstance()
  assertEquals(readInstance()?.pid, process.ppid)
  await rm(file())
})

test('a second server is refused while the first runs; the file of an ended one is taken over', async () => {
  const running = Bun.spawn(['sleep', '30'])
  try {
    await writeFile(file(), JSON.stringify({ pid: running.pid, port: 1 }))
    assertEquals(claimInstance(), running.pid)
    assertEquals(JSON.parse(await readFile(file(), 'utf8')).pid, running.pid)
  } finally {
    running.kill()
    await running.exited
  }
  assertEquals(claimInstance(), undefined)
  assertEquals(readInstance(), { pid: process.pid })
  // From a version without pid.
  await writeFile(file(), JSON.stringify({ port: 1 }))
  assertEquals(claimInstance(), undefined)
  removeInstance()
})

test('a file from before the last boot does not block: another program may have its pid by now', async () => {
  const running = Bun.spawn(['sleep', '30'])
  const boot = Date.now() / 1000 - uptime()
  const writtenAt = async (seconds: number) => {
    await writeFile(file(), JSON.stringify({ pid: running.pid, port: 1 }))
    await utimes(file(), seconds, seconds)
  }
  try {
    // The clock may have been corrected since the file was written: just before the boot time still counts.
    await writtenAt(boot - 10)
    assertEquals(claimInstance(), running.pid)
    await writtenAt(boot - 3600)
    assertEquals(claimInstance(), undefined)
    assertEquals(readInstance(), { pid: process.pid })
    removeInstance()
  } finally {
    running.kill()
    await running.exited
  }
})

// Windows has no signals between processes: kill() terminates the child without running its handlers.
const posix = process.platform !== 'win32'

/** Runs `onExit` in a child with `shutdown`, sends it `signal` once it is ready; resolves with output and exit code. */
async function signalled(signal: NodeJS.Signals, shutdown: string) {
  const script = `
    import { onExit } from './launcher/common.ts'
    onExit(() => console.log('cleanup'), async () => { console.log('shutdown'); ${shutdown} })
    console.log('ready')
    setInterval(() => {}, 1000)`
  const child = Bun.spawn([process.execPath, '-e', script], { stdout: 'pipe' })
  const reader = child.stdout.getReader()
  let output = ''
  while (!output.includes('ready')) output += new TextDecoder().decode((await reader.read()).value)
  const started = performance.now()
  child.kill(signal)
  for (let r = await reader.read(); !r.done; r = await reader.read()) output += new TextDecoder().decode(r.value)
  return { output: output.split('\n').filter(Boolean), code: await child.exited, ms: performance.now() - started }
}

test.skipIf(!posix)('SIGHUP runs the shutdown, then the cleanup', async () => {
  const { output, code } = await signalled('SIGHUP', 'await new Promise((r) => setTimeout(r, 100))')
  assertEquals(output, ['ready', 'shutdown', 'cleanup'])
  assertEquals(code, 129)
})

test.skipIf(!posix)('a shutdown that hangs is cut off after the time limit', async () => {
  const { output, code, ms } = await signalled('SIGTERM', 'await new Promise(() => {})')
  assertEquals(output, ['ready', 'shutdown', 'cleanup'])
  assertEquals(code, 143)
  assert(ms > 2_500 && ms < 6_000, `took ${ms} ms`)
})
