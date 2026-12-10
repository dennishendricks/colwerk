// Execution plans on a fake session: the statements sent, the timeout, and which errors the plan check skips
import { test } from 'bun:test'
import { explainPlan, planScans } from '../core/analysis/plans.ts'
import {
  AppError,
  type CellValue,
  DbError,
  type ExecuteOptions,
  type QueryResult,
  type Session,
} from '../core/types/index.ts'
import { assert, assertEquals, assertRejects } from './assert.ts'

type Answer = (sql: string) => CellValue[][] | Promise<CellValue[][]>

/** A session that answers `execute` with the rows of `answer` and records the statements and options. */
function fakeSession(answer: Answer) {
  const calls: { sql: string; options: ExecuteOptions }[] = []
  let cancelled = 0
  const session = {
    async execute(sql: string, options: ExecuteOptions): Promise<QueryResult> {
      calls.push({ sql, options })
      return { resultSets: [{ columns: [], rows: await answer(sql), truncated: false }], durationMs: 0 }
    },
    async cancel() {
      cancelled++
    },
  }
  return { session: session as unknown as Session, calls, cancelled: () => cancelled }
}

const noDrop = async () => {}

test('explainPlan runs the dialect EXPLAIN with the plan row limit', async () => {
  const { session, calls } = fakeSession(() => [
    ['a', 'line 1'],
    ['b', 'line 2'],
  ])
  const result = await explainPlan(session, 'duckdb', 'select 1', false, 5, noDrop)
  assertEquals(calls, [{ sql: 'explain select 1', options: { rowLimit: 10_000 } }])
  assertEquals(result.plan, 'line 1\nline 2')
  assertEquals(result.format, undefined)
  assert(result.durationMs >= 0)
})

test('explainPlan with analyze runs the statement through EXPLAIN ANALYZE', async () => {
  const { session, calls } = fakeSession(() => [['x']])
  await explainPlan(session, 'duckdb', 'select 1', true, 5, noDrop)
  assertEquals(calls[0]!.sql, 'explain analyze select 1')
})

test('explainPlan returns the format of JSON plans', async () => {
  const { session, calls } = fakeSession(() => [[{ Plan: { 'Node Type': 'Result' } } as unknown as CellValue]])
  const result = await explainPlan(session, 'postgres', 'select 1', false, 5, noDrop)
  assertEquals(calls[0]!.sql, 'explain (format json) select 1')
  assertEquals(result.format, 'postgres')
  assertEquals(JSON.parse(result.plan), { Plan: { 'Node Type': 'Result' } })
})

test('explainPlan cancels the statement after the timeout', async () => {
  const { session, cancelled } = fakeSession(
    () => new Promise((_, reject) => setTimeout(() => reject(new DbError('canceling statement')), 50)),
  )
  const error = await assertRejects(() => explainPlan(session, 'duckdb', 'select 1', false, 0.01, noDrop), AppError)
  assertEquals((error as AppError).key, 'timeout')
  assertEquals(cancelled(), 1)
})

test('planScans returns nothing for dialects without a plan check', async () => {
  const { session, calls } = fakeSession(() => [])
  assertEquals(await planScans(session, 'duckdb', ['select * from t'], noDrop), [])
  assertEquals(calls.length, 0)
})

test('planScans lists the full scans per statement and skips statements whose EXPLAIN fails', async () => {
  const plan = (table: string) => [{ Plan: { 'Node Type': 'Seq Scan', Schema: 'public', 'Relation Name': table } }]
  const { session, calls } = fakeSession((sql) => {
    if (sql.includes('broken')) throw new DbError('syntax error', '42601')
    return [[(sql.includes('orders') ? plan('orders') : plan('items')) as unknown as CellValue]]
  })
  const scans = await planScans(session, 'postgres', ['select * from orders', 'broken', 'select * from items'], noDrop)
  assertEquals(scans, [
    { statement: 'select * from orders', scan: { schema: 'public', table: 'orders' } },
    { statement: 'select * from items', scan: { schema: 'public', table: 'items' } },
  ])
  assertEquals(calls[0], { sql: 'explain (format json, verbose) select * from orders', options: { rowLimit: 10_000 } })
  assertEquals(calls.length, 3)
})

test('planScans stops on a lost connection and on errors that are not database errors', async () => {
  const lost = fakeSession(() => {
    throw new DbError('connection reset', 'ECONNRESET')
  })
  await assertRejects(() => planScans(lost.session, 'postgres', ['select 1', 'select 2'], noDrop), DbError)
  assertEquals(lost.calls.length, 1)

  const other = fakeSession(() => {
    throw new TypeError('bad plan')
  })
  await assertRejects(() => planScans(other.session, 'postgres', ['select 1'], noDrop), TypeError)
})
