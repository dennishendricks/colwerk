// Saved SQL snippets in snippets.json and their export files
import { test } from 'bun:test'
import { rm } from 'node:fs/promises'
import process from 'node:process'
import { tempDir } from './helpers.ts'
import { assertEquals } from './assert.ts'
import { parseSnippets, type Snippet, withSnippets } from '../core/data/snippets.ts'

const a: Snippet = { id: '1', name: 'active users', sql: 'SELECT 1' }

test('snippets: keeps only valid snippets, from a list or an export file', () => {
  assertEquals(parseSnippets(null), [])
  assertEquals(parseSnippets({ snippets: 1 }), [])
  const raw = [
    a,
    { id: '2', name: ' ', sql: 'x' },
    { id: '3', name: 'b', sql: 'x', dialect: 'nope' },
    { id: '4', name: 'c', sql: 'x', dialect: 'postgres', description: '', extra: 1 },
  ]
  const valid = [a, { id: '4', name: 'c', sql: 'x', dialect: 'postgres', description: undefined }]
  assertEquals(parseSnippets(raw), valid)
  assertEquals(parseSnippets({ snippets: raw }), valid)
})

test('snippets: replaces by id or by name and dialect, appends the others', () => {
  const pg: Snippet = { id: '2', name: 'active users', sql: 'SELECT 2', dialect: 'postgres' }
  assertEquals(withSnippets([a], [{ ...a, sql: 'SELECT 3' }]), [{ ...a, sql: 'SELECT 3' }])
  // Same name, other dialect: a snippet of its own.
  assertEquals(withSnippets([a], [pg]), [a, pg])
  // An imported snippet with a new id updates the stored one of the same name and dialect, which keeps its id.
  assertEquals(withSnippets([a, pg], [{ ...pg, id: 'new', sql: 'SELECT 4' }]), [a, { ...pg, sql: 'SELECT 4' }])
})

test('snippets: two saves at the same time both stay recorded', async () => {
  const dir = await tempDir()
  const before = process.env.COLWERK_DATA_DIR
  process.env.COLWERK_DATA_DIR = dir
  try {
    const { getSnippets, removeSnippet, saveSnippets } = await import('../server/utils/snippets.ts')
    const b: Snippet = { id: '2', name: 'b', sql: 'SELECT 2' }
    await Promise.all([saveSnippets([a]), saveSnippets([b])])
    assertEquals((await getSnippets()).map((s) => s.id).sort(), ['1', '2'])
    await removeSnippet('1')
    assertEquals(await getSnippets(), [b])
  } finally {
    if (before === undefined) delete process.env.COLWERK_DATA_DIR
    else process.env.COLWERK_DATA_DIR = before
    await rm(dir, { recursive: true })
  }
})
