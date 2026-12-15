// Temporary `.part` files recorded in the data directory and removed at the next start
import { afterAll, beforeAll, test } from 'bun:test'
import { readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { removeLeftPartFiles, trackPartFile } from '../core/data/part-files.ts'
import { assertEquals } from './assert.ts'
import { tempDir } from './helpers.ts'

let dir: string
const dataDir = process.env.COLWERK_DATA_DIR
beforeAll(async () => (dir = process.env.COLWERK_DATA_DIR = await tempDir()))
afterAll(async () => {
  if (dataDir === undefined) delete process.env.COLWERK_DATA_DIR
  else process.env.COLWERK_DATA_DIR = dataDir
  await rm(dir, { recursive: true, force: true })
})

test('part-files: a released file is forgotten, one left behind is removed at the next start', async () => {
  const done = join(dir, 'done.csv.1.part')
  const left = join(dir, 'left.csv.2.part')
  await writeFile(done, 'x')
  await writeFile(left, 'x')
  await (
    await trackPartFile(done)
  )()
  await trackPartFile(left)
  await removeLeftPartFiles()
  assertEquals((await readdir(dir)).sort(), ['done.csv.1.part', 'part-files'])
  assertEquals(await readdir(join(dir, 'part-files')), [])
})

test('part-files: a marker naming anything but a .part file removes only the marker', async () => {
  const other = join(dir, 'data.csv')
  await writeFile(other, 'x')
  await trackPartFile(other)
  await removeLeftPartFiles()
  assertEquals(await readdir(join(dir, 'part-files')), [])
  assertEquals((await readdir(dir)).includes('data.csv'), true)
})

test('part-files: nothing to do without a marker folder', async () => {
  await rm(join(dir, 'part-files'), { recursive: true })
  await removeLeftPartFiles()
})
