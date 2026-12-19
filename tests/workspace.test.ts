// Saved editor tabs per window (server/utils/workspace.ts) in a temporary data directory
import { afterAll, afterEach, beforeEach, test } from 'bun:test'
import { readdir, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { assertEquals } from './assert.ts'
import { tempDir } from './helpers.ts'

interface WindowWorkspace {
  tabs: unknown[]
  activeTabId?: string
  split?: unknown
}

// Through a variable, so that type checking (tsconfig.bun.json) does not follow it into the Nitro sources.
const path = '../server/utils/workspace.ts'
const { getWorkspace, saveWindowWorkspace } = (await import(path)) as {
  getWorkspace(): Promise<{ windows: Record<string, WindowWorkspace> }>
  saveWindowWorkspace(window: string, workspace: WindowWorkspace): Promise<void>
}

const previous = process.env.COLWERK_DATA_DIR
let dir: string

beforeEach(async () => {
  dir = await tempDir()
  process.env.COLWERK_DATA_DIR = dir
})

afterEach(() => rm(dir, { recursive: true, force: true }))

afterAll(() => {
  if (previous === undefined) delete process.env.COLWERK_DATA_DIR
  else process.env.COLWERK_DATA_DIR = previous
})

test('without a file the workspace has no windows', async () => {
  assertEquals(await getWorkspace(), { windows: {} })
})

test('windows are saved side by side, in a file only the user can read', async () => {
  await saveWindowWorkspace('main', { tabs: [{ id: 'a' }], activeTabId: 'a' })
  await saveWindowWorkspace('w2', { tabs: [{ id: 'b' }] })
  assertEquals(await getWorkspace(), {
    windows: { main: { tabs: [{ id: 'a' }], activeTabId: 'a' }, w2: { tabs: [{ id: 'b' }] } },
  })
  if (process.platform !== 'win32') assertEquals((await stat(join(dir, 'workspace.json'))).mode & 0o777, 0o600)
  assertEquals(await readdir(dir), ['workspace.json'])
})

test('the split view is saved with the tabs', async () => {
  const split = { tabIds: ['a', 'b'], direction: 'vertical' }
  await saveWindowWorkspace('main', { tabs: [{ id: 'a' }, { id: 'b' }], activeTabId: 'b', split })
  assertEquals((await getWorkspace()).windows.main?.split, split)
})

test('a window without tabs is removed, except main', async () => {
  await saveWindowWorkspace('main', { tabs: [{ id: 'a' }] })
  await saveWindowWorkspace('w2', { tabs: [{ id: 'b' }] })
  await saveWindowWorkspace('w2', { tabs: [] })
  await saveWindowWorkspace('main', { tabs: [] })
  assertEquals(await getWorkspace(), { windows: { main: { tabs: [] } } })
})

test('the file of the time before windows becomes the main window', async () => {
  await writeFile(join(dir, 'workspace.json'), JSON.stringify({ tabs: [{ id: 'old' }], activeTabId: 'old' }))
  assertEquals(await getWorkspace(), { windows: { main: { tabs: [{ id: 'old' }], activeTabId: 'old' } } })
})

test('windows saving at the same time keep each other', async () => {
  const labels = ['main', 'w1', 'w2', 'w3', 'w4', 'w5']
  await Promise.all(labels.map((label) => saveWindowWorkspace(label, { tabs: [label] })))
  const { windows } = await getWorkspace()
  assertEquals(Object.keys(windows).sort(), labels)
})

test('a damaged file is moved aside, and the workspace starts empty and is saved again', async () => {
  for (const damaged of ['{', 'null']) {
    await writeFile(join(dir, 'workspace.json'), damaged)
    assertEquals(await getWorkspace(), { windows: {} })
    await saveWindowWorkspace('main', { tabs: ['a'] })
    assertEquals(await getWorkspace(), { windows: { main: { tabs: ['a'] } } })
  }
  assertEquals((await readdir(dir)).filter((f) => f.startsWith('workspace.json.corrupt-')).length, 2)
})
