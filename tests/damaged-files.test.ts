// Damaged snippets, settings and tours files of the data directory are kept aside, not overwritten by the next save
import { afterAll, beforeAll, test } from 'bun:test'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { defaultSettings } from '../core/data/settings.ts'
import { assertEquals } from './assert.ts'
import { tempDir } from './helpers.ts'
import { getSettings, saveSettings } from '../server/utils/settings.ts'
import { getSnippets, saveSnippets } from '../server/utils/snippets.ts'
import { getTourStates, setTourStatus } from '../server/utils/tours.ts'

const previous = process.env.COLWERK_DATA_DIR
let dir: string

beforeAll(async () => {
  dir = await tempDir()
  process.env.COLWERK_DATA_DIR = dir
})

afterAll(async () => {
  if (previous === undefined) delete process.env.COLWERK_DATA_DIR
  else process.env.COLWERK_DATA_DIR = previous
  await rm(dir, { recursive: true, force: true })
})

/** Contents of the copies of `name` that were moved aside. */
const aside = async (name: string) =>
  Promise.all(
    (await readdir(dir)).filter((f) => f.startsWith(`${name}.corrupt-`)).map((f) => readFile(join(dir, f), 'utf8')),
  )

const cases = [
  {
    name: 'snippets.json',
    read: getSnippets,
    empty: [],
    save: () => saveSnippets([{ id: '1', name: 'a', sql: 'SELECT 1' }]),
  },
  { name: 'settings.json', read: getSettings, empty: defaultSettings, save: () => saveSettings({}) },
  { name: 'tours.json', read: getTourStates, empty: {}, save: () => setTourStatus('a', 'completed') },
]

for (const { name, read, empty, save } of cases) {
  // Invalid JSON, and JSON of another shape: the next save would replace either.
  for (const damaged of ['{"a": 1,}', '"text"']) {
    test(`a damaged ${name} is kept aside before it is replaced: ${damaged}`, async () => {
      await rm(dir, { recursive: true, force: true })
      await mkdir(dir)
      await writeFile(join(dir, name), damaged)
      // Several reads at once move it only once.
      assertEquals(await Promise.all([read(), read()]), [empty, empty] as never)
      await save()
      assertEquals(await aside(name), [damaged])
    })
  }
}
