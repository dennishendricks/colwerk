import { test } from 'bun:test'
import { assert, assertEquals } from './assert.ts'
import { limitRows, MCP_ANSWER_CHARS, MCP_CELL_CHARS } from '../core/mcp/limits.ts'

test('mcp limits: long cells are cut, short ones and other values stay', () => {
  const long = 'x'.repeat(MCP_CELL_CHARS + 5)
  const { rows, dropped } = limitRows([[1, null, true, 'a', { k: 'v' }, long, [long]]])
  assertEquals(dropped, false)
  assertEquals(rows[0]!.slice(0, 5), [1, null, true, 'a', { k: 'v' }])
  assertEquals(rows[0]![5], `${'x'.repeat(MCP_CELL_CHARS)}… [cut, ${MCP_CELL_CHARS + 5} characters in all]`)
  assert(typeof rows[0]![6] === 'string' && rows[0]![6].endsWith(`[cut, ${MCP_CELL_CHARS + 9} characters in all]`))
})

test('mcp limits: rows past the size of an answer are left out, the first row always stays', () => {
  const row = ['y'.repeat(MCP_CELL_CHARS)]
  const { rows, dropped } = limitRows(Array.from({ length: 20 }, () => row))
  assertEquals(dropped, true)
  assert(rows.length > 0 && rows.length < 20 && JSON.stringify(rows).length <= MCP_ANSWER_CHARS)
  assertEquals(limitRows([['z'.repeat(MCP_CELL_CHARS)]]).rows.length, 1)
})
