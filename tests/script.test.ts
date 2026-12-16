import { expect, test } from 'bun:test'
import { assertEquals } from './assert.ts'
import { runScript, takeRows } from '../core/drivers/script.ts'
import { TransactionTracker } from '../core/drivers/transaction.ts'
import { DbError } from '../core/types/errors.ts'
import type { QueryParams } from '../core/sql/params.ts'

const wrap = (e: unknown) => (e instanceof DbError ? e : new DbError(String(e)))
const columns = [{ name: 'x', type: 'int' }]
const failure = (run: Promise<unknown>) =>
  run.then(
    () => {
      throw new Error('no error')
    },
    (e: DbError) => e,
  )

test('script: statements run one by one with their ranges, result sets cut to the row limit', async () => {
  const sql = 'select 1; select 2;\nupdate t set x = 1'
  const seen: string[] = []
  const result = await runScript(sql, 'postgres', { rowLimit: 2, wrap }, async (bound, range) => {
    seen.push(bound.sql)
    if (bound.sql.startsWith('update')) return { resultSets: [], affectedRows: 3 }
    const n = bound.sql === 'select 1' ? 2 : 3
    return { resultSets: [{ columns, rows: Array.from({ length: n }, (_, i) => [i]), statement: range }] }
  })
  assertEquals(seen, ['select 1', 'select 2', 'update t set x = 1'])
  assertEquals(
    result.resultSets.map((s) => [s.rows.length, s.truncated, s.statement]),
    [
      [2, false, { from: 0, to: 8 }],
      [2, true, { from: 10, to: 18 }],
    ],
  )
  // Affected rows only count without result sets.
  expect(result.affectedRows).toBeUndefined()
  expect(result.durationMs).toBeGreaterThanOrEqual(0)
})

test('script: affected rows add up; statements that report none leave them unset', async () => {
  const run = (counts: (number | undefined)[]) =>
    runScript(counts.map(() => 'delete from t').join(';'), 'postgres', { rowLimit: 10, wrap }, async (_b, range) => ({
      resultSets: [],
      affectedRows: counts[range.from / 14],
    }))
  expect((await run([2, undefined, 3])).affectedRows).toBe(5)
  expect((await run([undefined])).affectedRows).toBeUndefined()
  expect((await run([0])).affectedRows).toBe(0)
})

test('script: a truncated flag of the driver stays set', async () => {
  const result = await runScript('select 1', 'postgres', { rowLimit: 5, wrap }, async () => ({
    resultSets: [{ columns, rows: [[1]], truncated: true }],
  }))
  expect(result.resultSets[0]!.truncated).toBe(true)
})

test('script: the error of a statement is numbered and located in the script, bound uses mapped back', async () => {
  const params: QueryParams = { long_name: { type: 'number', value: '1' } }
  const sql = 'select 1;\nselect ${long_name}, oops'
  const fail = (sql: string, label?: string) =>
    failure(
      runScript(sql, 'postgres', { rowLimit: 1, params, wrap, label }, async (bound) => {
        if (!bound.sql.includes('oops')) return { resultSets: [] }
        throw new DbError('syntax error', '42601', bound.sql.indexOf('oops'))
      }),
    )
  let err = await fail(sql)
  expect(err.message).toBe('Statement 2: syntax error')
  expect(err.position).toBe(sql.indexOf('oops'))
  // A single statement keeps its message.
  err = await fail('select ${long_name}, oops')
  expect(err.message).toBe('syntax error')
  expect(err.position).toBe(21)
  err = await fail(sql, 'Batch')
  expect(err.message).toBe('Batch 2: syntax error')
})

test('script: errors that are no DbError go through wrap, without position', async () => {
  const err = await failure(
    runScript('select 1; select 2', 'postgres', { rowLimit: 1, wrap }, async () => {
      throw new Error('boom')
    }),
  )
  expect(err).toBeInstanceOf(DbError)
  expect(err.message).toBe('Statement 1: Error: boom')
  expect(err.position).toBeUndefined()
})

test('script: split options and the statement count reach the driver', async () => {
  const counts: number[] = []
  await runScript(
    'select 1; select 2\nGO\nselect 3',
    'mssql',
    { rowLimit: 1, wrap, split: { semicolons: false } },
    async (_b, _r, count) => {
      counts.push(count)
      return { resultSets: [] }
    },
  )
  assertEquals(counts, [2, 2])
})

test('takeRows: fills up to the limit and tells whether to read on', () => {
  const set = { rows: [] as number[][], truncated: false }
  expect(takeRows(set, [[1], [2]], 3)).toBe(true)
  expect(takeRows(set, [[3]], 3)).toBe(true)
  expect(set.truncated).toBe(false)
  expect(takeRows(set, [[4]], 3)).toBe(false)
  expect(set.truncated).toBe(true)
  assertEquals(set.rows, [[1], [2], [3]])
  expect(takeRows({ rows: [], truncated: false }, [[1], [2]], 1)).toBe(false)
})

test('transactions: set transaction and savepoint open one, commit and rollback close it', async () => {
  const changes: boolean[] = []
  const tx = new TransactionTracker('oracle', (open) => changes.push(open))
  const run = (text: string) => tx.run(text, async () => tx.open)
  expect(await run("select 'savepoint' from dual")).toBe(false)
  expect(await run('SAVEPOINT a')).toBe(true)
  expect(await run('set transaction read only')).toBe(true)
  await run('rollback to savepoint a')
  expect(tx.state).toBe('open')
  await run('rollback work to a')
  expect(tx.state).toBe('open')
  // A failing COMMIT leaves the transaction open.
  await tx.run('commit', () => Promise.reject(new Error('x'))).catch(() => {})
  expect(tx.state).toBe('open')
  await run('commit')
  expect(tx.state).toBe('idle')
  assertEquals(changes, [true, false])
})
