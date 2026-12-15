import { test } from 'bun:test'
import { assert, assertEquals } from './assert.ts'
import {
  limitList,
  limitRows,
  limitText,
  MCP_ANSWER_CHARS,
  MCP_CELL_CHARS,
  MCP_LIST_ITEMS,
} from '../core/mcp/limits.ts'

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

test('mcp limits: listings stop at the entry limit or the size of an answer, the first entry always stays', () => {
  assertEquals(limitList([1, 2]), { items: [1, 2], complete: true })
  const many = limitList(Array.from({ length: MCP_LIST_ITEMS + 1 }, (_, i) => i))
  assertEquals([many.items.length, many.complete], [MCP_LIST_ITEMS, false])
  const big = limitList(Array.from({ length: 20 }, () => 'y'.repeat(MCP_ANSWER_CHARS / 10)))
  assert(!big.complete && big.items.length > 0 && JSON.stringify(big.items).length <= MCP_ANSWER_CHARS)
  assertEquals(limitList(['z'.repeat(MCP_ANSWER_CHARS + 1)]).items.length, 1)
})

test('mcp limits: long texts are cut with a note', () => {
  assertEquals(limitText('create table t (a int)'), { text: 'create table t (a int)', complete: true })
  const { text, complete } = limitText('x'.repeat(MCP_ANSWER_CHARS + 3))
  assertEquals(complete, false)
  assertEquals(text, `${'x'.repeat(MCP_ANSWER_CHARS)}\n… [cut, ${MCP_ANSWER_CHARS + 3} characters in all]`)
})
