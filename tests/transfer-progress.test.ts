// Progress of exports and imports as shown in the app (core/transfer/progress.ts, app/utils/transfer-progress.ts)
import { test } from 'bun:test'
import { assertEquals } from './assert.ts'
import { formatBytes, fraction } from '../app/utils/transfer-progress.ts'

test('fraction: undefined without a total or past an estimated one', () => {
  assertEquals(fraction({ done: 25, total: 100, unit: 'rows' }), 0.25)
  assertEquals(fraction({ done: 100, total: 100, unit: 'rows' }), 1)
  assertEquals(fraction({ done: 25, unit: 'rows' }), undefined)
  assertEquals(fraction({ done: 0, total: 0, unit: 'bytes' }), undefined)
  assertEquals(fraction({ done: 101, total: 100, unit: 'rows' }), undefined)
})

test('formatBytes: decimal units in the notation of the language', () => {
  assertEquals(formatBytes(0, 'en'), '0 B')
  assertEquals(formatBytes(999, 'en'), '999 B')
  assertEquals(formatBytes(1500, 'en'), '1.5 KB')
  assertEquals(formatBytes(12_340_000, 'de'), '12,3 MB')
  assertEquals(formatBytes(5e15, 'en'), '5,000 TB')
})
