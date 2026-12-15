// The launcher's shutdown on signals (launcher/common.ts)
import { test } from 'bun:test'
import process from 'node:process'
import { assert, assertEquals } from './assert.ts'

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

test('SIGHUP runs the shutdown, then the cleanup', async () => {
  const { output, code } = await signalled('SIGHUP', 'await new Promise((r) => setTimeout(r, 100))')
  assertEquals(output, ['ready', 'shutdown', 'cleanup'])
  assertEquals(code, 129)
})

test('a shutdown that hangs is cut off after the time limit', async () => {
  const { output, code, ms } = await signalled('SIGTERM', 'await new Promise(() => {})')
  assertEquals(output, ['ready', 'shutdown', 'cleanup'])
  assertEquals(code, 143)
  assert(ms > 2_500 && ms < 6_000, `took ${ms} ms`)
})
