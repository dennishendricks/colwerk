import { test } from 'bun:test'
import { assertEquals } from './assert.ts'
import { addToHistory, HISTORY_LIMIT, type HistoryEntry } from '../core/data/history.ts'
import { AUDIT_SQL_LIMIT } from '../core/mcp/audit.ts'

const entry = (id: string, sql: string, connectionId = 'c1'): HistoryEntry => ({
  id,
  connectionId,
  sql,
  executedAt: '2026-01-01T00:00:00.000Z',
})

test('history: newest first, capped', () => {
  let history: HistoryEntry[] = []
  for (let i = 0; i < HISTORY_LIMIT + 5; i++) history = addToHistory(history, entry(String(i), `select ${i}`))
  assertEquals(history.length, HISTORY_LIMIT)
  assertEquals(history[0]!.id, String(HISTORY_LIMIT + 4))
  assertEquals(history.at(-1)!.id, '5')
})

test('history: capped at a given limit', () => {
  let history: HistoryEntry[] = []
  for (let i = 0; i < 15; i++) history = addToHistory(history, entry(String(i), `select ${i}`), 10)
  assertEquals(history.length, 10)
  assertEquals(history.at(-1)!.id, '5')
})

test('history: a repeat of the newest query replaces it', () => {
  let history = [entry('1', 'select 1'), entry('2', 'select 2')]
  history = addToHistory(history, entry('3', 'select 1'))
  assertEquals(
    history.map((e) => e.id),
    ['3', '2'],
  )
  // Same SQL on another connection, or not the newest entry: kept.
  history = addToHistory(history, entry('4', 'select 1', 'c2'))
  history = addToHistory(history, entry('5', 'select 2'))
  assertEquals(
    history.map((e) => e.id),
    ['5', '4', '3', '2'],
  )
})

test('history: long SQL and errors are cut off, a repeat of a cut query still replaces it', () => {
  const sql = `select '${'x'.repeat(AUDIT_SQL_LIMIT)}'`
  const [cut] = addToHistory([], { ...entry('1', sql), error: 'e'.repeat(AUDIT_SQL_LIMIT + 1) })
  assertEquals(cut!.sql, `${sql.slice(0, AUDIT_SQL_LIMIT)}\n-- cut off, ${sql.length} characters in all`)
  assertEquals(cut!.error, `${'e'.repeat(AUDIT_SQL_LIMIT)}… [cut, ${AUDIT_SQL_LIMIT + 1} characters in all]`)
  assertEquals(addToHistory([cut!], entry('2', sql)).length, 1)
})
