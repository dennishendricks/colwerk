// Column profile of the result grid and the transposed result
import { test } from 'bun:test'
import { assertEquals } from './assert.ts'
import { profileColumn } from '../app/utils/column-profile.ts'
import { transposeResult } from '../app/utils/grid-transpose.ts'

test('column profile: counts, NULLs, min/max as numbers and top values', () => {
  const p = profileColumn([3, '10', null, 3, '2.5', null], 2)
  assertEquals([p.rows, p.nulls, p.distinct, p.min, p.max], [6, 2, 3, '2.5', '10'])
  assertEquals(p.top[0], { value: 3, count: 2 })
  assertEquals(p.histogram, [
    { from: 2.5, to: 6.25, count: 3 },
    { from: 6.25, to: 10, count: 1 },
  ])
})

test('column profile: text has no histogram, timestamps have one', () => {
  const text = profileColumn(['b', 'a', 'b'])
  assertEquals([text.min, text.max, text.histogram, text.temporal], ['a', 'b', undefined, false])
  const ts = profileColumn(['2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z'], 1)
  assertEquals([ts.temporal, ts.histogram?.[0]?.count], [true, 2])
  assertEquals(profileColumn([null]).histogram, undefined)
  assertEquals(profileColumn([5, 5]).histogram, [{ from: 5, to: 5, count: 2 }])
})

test('transpose: one row per column, one column per row', () => {
  const t = transposeResult(
    {
      columns: [
        { name: 'id', type: 'int' },
        { name: 'name', type: 'text' },
      ],
      rows: [
        [1, 'a'],
        [2, null],
      ],
      truncated: true,
    },
    'column',
  )
  assertEquals(
    t.columns.map((c) => c.name),
    ['column', '1', '2'],
  )
  assertEquals(t.rows, [
    ['id', 1, 2],
    ['name', 'a', null],
  ])
})
