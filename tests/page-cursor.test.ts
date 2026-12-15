// Page cursor on a fake session: pages and offsets, holding the stream back, closing, idle timeout and errors
import { test } from 'bun:test'
import { PageCursor } from '../core/session/page-cursor.ts'
import { type CellValue, DbError, type RowSink, type Session } from '../core/types/index.ts'
import { assert, assertEquals, assertRejects } from './assert.ts'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** A session whose `stream` yields the numbers 0..total-1 in chunks; `read` counts the rows handed to the sink. */
function fakeSession(total: number, chunk: number, opts: { gate?: Promise<void>; failAfter?: number } = {}) {
  const state = { read: 0, finished: false, failed: undefined as unknown }
  const session = {
    async stream(_sql: string, sink: RowSink) {
      sink.columns([])
      await opts.gate
      try {
        for (let i = 0; i < total; i += chunk) {
          if (opts.failAfter !== undefined && i >= opts.failAfter) throw new DbError('connection reset', 'ECONNRESET')
          const rows: CellValue[][] = []
          for (let j = i; j < Math.min(i + chunk, total); j++) rows.push([j])
          state.read += rows.length
          await sink.rows(rows)
        }
        state.finished = true
      } catch (e) {
        state.failed = e
        throw e
      }
    },
  }
  return { session: session as unknown as Session, state }
}

const values = (rows: CellValue[][]) => rows.map((r) => r[0])

test('pages follow each other with offset and truncated flag', async () => {
  const { session } = fakeSession(10, 3)
  const cursor = new PageCursor(session, 'select', 0, 4)
  const first = await cursor.next(4)
  assertEquals(values(first.rows), [0, 1, 2, 3])
  assertEquals(first.truncated, true)
  assertEquals(cursor.offset, 4)
  const second = await cursor.next(4)
  assertEquals(values(second.rows), [4, 5, 6, 7])
  assertEquals(second.truncated, true)
  const last = await cursor.next(4)
  assertEquals(values(last.rows), [8, 9])
  assertEquals(last.truncated, false)
  assertEquals(cursor.offset, 10)
  await cursor.close()
})

test('a result that ends on a page boundary marks the last page as not truncated', async () => {
  const { session } = fakeSession(8, 3)
  const cursor = new PageCursor(session, 'select', 0, 4)
  assertEquals((await cursor.next(4)).truncated, true)
  const last = await cursor.next(4)
  assertEquals(values(last.rows), [4, 5, 6, 7])
  assertEquals(last.truncated, false)
  await cursor.close()
})

test('the start offset skips rows, and the page size can change between pages', async () => {
  const { session } = fakeSession(20, 4)
  const cursor = new PageCursor(session, 'select', 5, 3)
  assertEquals(values((await cursor.next(3)).rows), [5, 6, 7])
  assertEquals(cursor.offset, 8)
  assertEquals(values((await cursor.next(5)).rows), [8, 9, 10, 11, 12])
  assertEquals(cursor.offset, 13)
  await cursor.close()
})

test('the stream waits after a page instead of reading the whole result', async () => {
  const { session, state } = fakeSession(1000, 10)
  const cursor = new PageCursor(session, 'select', 0, 5)
  await cursor.next(5)
  await sleep(10)
  assert(state.read <= 20, `read ${state.read} rows ahead`)
  assertEquals(state.finished, false)
  await cursor.close()
})

test('close aborts the waiting stream and resolves once it has ended', async () => {
  const { session, state } = fakeSession(1000, 10)
  const cursor = new PageCursor(session, 'select', 0, 5)
  await cursor.next(5)
  await cursor.close()
  assertEquals(cursor.closed, true)
  assertEquals(state.finished, false)
  assertEquals((state.failed as Error).message, 'cursor closed')
})

test('close during a pending page rejects the page', async () => {
  const gate = Promise.withResolvers<void>()
  const { session } = fakeSession(100, 10, { gate: gate.promise })
  const cursor = new PageCursor(session, 'select', 0, 5)
  const page = cursor.next(5)
  const closed = cursor.close()
  gate.resolve()
  await assertRejects(() => page, Error, 'cursor closed')
  await closed
})

test('a failing stream rejects the pending page and every later one', async () => {
  const { session } = fakeSession(100, 10, { failAfter: 20 })
  const cursor = new PageCursor(session, 'select', 0, 5)
  assertEquals(values((await cursor.next(5)).rows), [0, 1, 2, 3, 4])
  assertEquals(values((await cursor.next(5)).rows), [5, 6, 7, 8, 9])
  assertEquals(values((await cursor.next(5)).rows), [10, 11, 12, 13, 14])
  // The stream fails at row 20 while rows 15..19 are buffered: the error wins over them.
  await assertRejects(() => cursor.next(10), DbError, 'connection reset')
  await assertRejects(() => cursor.next(5), DbError, 'connection reset')
  await cursor.close()
})

test('closeWhenIdle closes the cursor unless next is called in time', async () => {
  const idle = new PageCursor(fakeSession(100, 10).session, 'select', 0, 5)
  await idle.next(5)
  idle.closeWhenIdle(20)
  await sleep(50)
  assertEquals(idle.closed, true)

  const busy = new PageCursor(fakeSession(100, 10).session, 'select', 0, 5)
  await busy.next(5)
  busy.closeWhenIdle(30)
  await sleep(10)
  await busy.next(5)
  await sleep(40)
  assertEquals(busy.closed, false)
  await busy.close()
})

// The budget of a page (core/session/result-limits.ts): rows past it start the next page instead of being lost.
test('a page keeps the rows its fit allows, the others start the next page', async () => {
  const { session } = fakeSession(10, 3)
  const cursor = new PageCursor(session, 'select', 0, 4)
  const first = await cursor.next(4, (rows) => ({ count: Math.min(rows.length, 2), cut: [] }))
  assertEquals(values(first.rows), [0, 1])
  assertEquals(first.truncated, true)
  assertEquals(cursor.offset, 2)
  const cut = [{ row: 2, column: 0, length: 9, key: 1 }]
  const second = await cursor.next(4, (rows) => ({ count: rows.length, cut }))
  assertEquals(values(second.rows), [2, 3, 4, 5])
  assertEquals(second.cut, cut)
  await cursor.close()
})
