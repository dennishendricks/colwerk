// Atomic writes of the data directory's files and the queue serializing them
import { test } from 'bun:test'
import { mkdir, readdir, readFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { tempDir } from './helpers.ts'
import { assertEquals, assertRejects } from './assert.ts'
import { serializer, writeAtomic } from '../core/data/atomic-file.ts'

async function withDir(fn: (dir: string) => Promise<void>) {
  const dir = await tempDir()
  try {
    await fn(dir)
  } finally {
    await rm(dir, { recursive: true })
  }
}

test('atomic-file: writes the file with mode 0600, no temporary file left', () =>
  withDir(async (dir) => {
    const file = join(dir, 'sub', 'a.json')
    await writeAtomic(file, '{"a":1}')
    assertEquals(await readFile(file, 'utf8'), '{"a":1}')
    if (process.platform !== 'win32') assertEquals((await stat(file)).mode & 0o777, 0o600)
    assertEquals(await readdir(join(dir, 'sub')), ['a.json'])
  }))

test('atomic-file: a failed rename leaves no temporary file', () =>
  withDir(async (dir) => {
    // A non-empty directory in place of the file makes the rename fail.
    const file = join(dir, 'a.json')
    await mkdir(join(file, 'x'), { recursive: true })
    await assertRejects(() => writeAtomic(file, '{}'))
    assertEquals(await readdir(dir), ['a.json'])
  }))

test('atomic-file: the queue runs one call after the other, also after a failure', async () => {
  const serialized = serializer()
  const order: string[] = []
  const slow = serialized(async () => {
    await new Promise((r) => setTimeout(r, 20))
    order.push('slow')
    throw new Error('x')
  })
  const fast = serialized(async () => order.push('fast'))
  await assertRejects(() => slow)
  await fast
  assertEquals(order, ['slow', 'fast'])
})
