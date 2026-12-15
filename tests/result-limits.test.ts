// Size limits of the editor's results: cut cells with their full values kept per tab, the budget of a run
import { test } from 'bun:test'
import { assert, assertEquals } from './assert.ts'
import { AppError, type CellValue, type QueryResult } from '../core/types/index.ts'
import { CELL_CHARS, CellCache, limitResult } from '../core/session/result-limits.ts'

function thrown(fn: () => unknown): AppError {
  try {
    fn()
  } catch (e) {
    assert(e instanceof AppError)
    return e
  }
  throw new Error('expected an error')
}

test('result limits: long cells are cut to a string, their full value can be fetched by the same tab only', () => {
  const cells = new CellCache()
  const long = 'x'.repeat(CELL_CHARS + 5)
  const json = { text: long }
  const rows: CellValue[][] = [[1, null, 'a', long, json]]
  const { count, cut } = cells.fit('tab', rows, Infinity)
  assertEquals(count, 1)
  assertEquals(rows[0]!.slice(0, 3), [1, null, 'a'])
  assertEquals(rows[0]![3], 'x'.repeat(CELL_CHARS))
  assertEquals(rows[0]![4], JSON.stringify(json).slice(0, CELL_CHARS))
  assertEquals(
    cut.map(({ row, column, length }) => ({ row, column, length })),
    [
      { row: 0, column: 3, length: CELL_CHARS + 5 },
      { row: 0, column: 4, length: JSON.stringify(json).length },
    ],
  )
  assertEquals(cells.get('tab', cut[0]!.key), long)
  assertEquals(cells.get('tab', cut[1]!.key), json)
  assertEquals(thrown(() => cells.get('other', cut[0]!.key)).key, 'cellGone')
  cells.drop('tab')
  thrown(() => cells.get('tab', cut[0]!.key))
})

test('result limits: the oldest full values are dropped past the limit', () => {
  const cells = new CellCache(3 * CELL_CHARS)
  const keys = [0, 1, 2].map((i) => cells.fit('tab', [[String(i).repeat(2 * CELL_CHARS)]], Infinity).cut[0]!.key)
  thrown(() => cells.get('tab', keys[0]!))
  thrown(() => cells.get('tab', keys[1]!))
  assertEquals(cells.get('tab', keys[2]!), '2'.repeat(2 * CELL_CHARS))
})

test('result limits: the budget of a run truncates later result sets, the first row always stays', () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i): CellValue[] => ['y'.repeat(100), i])
  const result: QueryResult = {
    resultSets: [
      { columns: [], rows: rows(5), truncated: false },
      { columns: [], rows: rows(5), truncated: false },
      { columns: [], rows: rows(5), truncated: false },
    ],
    durationMs: 1,
  }
  // 101 characters a row: the first set fits, the second gets two rows, the third none.
  limitResult(new CellCache(), 'tab', result, 101 * 7)
  assertEquals(
    result.resultSets.map((s) => [s.rows.length, s.truncated]),
    [
      [5, false],
      [2, true],
      [0, true],
    ],
  )
  const single: QueryResult = { resultSets: [{ columns: [], rows: rows(3), truncated: false }], durationMs: 1 }
  limitResult(new CellCache(), 'tab', single, 10)
  assertEquals(single.resultSets[0]!.rows.length, 1)
})
