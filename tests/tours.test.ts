// Status of the guided tours stored in tours.json
import { test } from 'bun:test'
import { rm } from 'node:fs/promises'
import process from 'node:process'
import { tempDir } from './helpers.ts'
import { assertEquals } from './assert.ts'
import { parseTourStates, withTourStatus } from '../core/data/tours.ts'

test('tours: keeps only valid states', () => {
  assertEquals(parseTourStates(null), {})
  assertEquals(parseTourStates([1]), {})
  assertEquals(parseTourStates({ a: 'completed', b: 'cancelled', c: 'open', d: 1 }), { a: 'completed', b: 'cancelled' })
})

test('tours: sets a status, a completed tour stays completed when cancelled', () => {
  assertEquals(withTourStatus({}, 'a', 'cancelled'), { a: 'cancelled' })
  assertEquals(withTourStatus({ a: 'cancelled' }, 'a', 'completed'), { a: 'completed' })
  assertEquals(withTourStatus({ a: 'completed' }, 'a', 'cancelled'), { a: 'completed' })
  assertEquals(withTourStatus({ a: 'completed', b: 'cancelled' }, 'a', 'open'), { b: 'cancelled' })
})

test('tours: two status changes at the same time both stay recorded', async () => {
  const dir = await tempDir()
  const before = process.env.COLWERK_DATA_DIR
  process.env.COLWERK_DATA_DIR = dir
  try {
    const { getTourStates, setTourStatus } = await import('../server/utils/tours.ts')
    await Promise.all([setTourStatus('a', 'completed'), setTourStatus('b', 'cancelled')])
    assertEquals(await getTourStates(), { a: 'completed', b: 'cancelled' })
  } finally {
    if (before === undefined) delete process.env.COLWERK_DATA_DIR
    else process.env.COLWERK_DATA_DIR = before
    await rm(dir, { recursive: true })
  }
})
