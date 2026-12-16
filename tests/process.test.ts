// Command line tools run without shell (core/platform/process.ts): output, stdin, missing tools and the timeout
import { test } from 'bun:test'
import process from 'node:process'
import { ProcessTimeout, run } from '../core/platform/process.ts'
import { assertEquals, assertRejects } from './assert.ts'

const posix = test.skipIf(process.platform === 'win32')

posix('run: stdout, stderr and the exit code; the input goes to stdin', async () => {
  assertEquals(await run('sh', ['-c', 'cat; echo err >&2; exit 3'], { input: 'in' }), {
    code: 3,
    stdout: 'in',
    stderr: 'err\n',
  })
})

test('run: a tool that is not installed gives undefined', async () => {
  assertEquals(await run('colwerk-no-such-tool', []), undefined)
})

posix('run: a tool that gives no answer within the timeout is killed', async () => {
  await assertRejects(() => run('sleep', ['5'], { timeout: 50 }), ProcessTimeout)
})

posix('run: a tool that does not read stdin does not fail the call', async () => {
  assertEquals((await run('true', [], { input: 'x'.repeat(1 << 20) }))?.code, 0)
})
