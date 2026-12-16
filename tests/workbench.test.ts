// Workbench behaviour on top of the drivers: timeout, cancelling on tab close, DuckDB read-only, introspection cache.
import { jest, setSystemTime, test } from 'bun:test'
import { rm } from 'node:fs/promises'
import { assert, assertEquals, assertMatch, assertRejects } from './assert.ts'
import { join } from 'node:path'
import { AppError, type ConnectionConfig, DbError, type Session, type TransactionState } from '../core/types/index.ts'
import type { PlanFormat } from '../core/engine/runtime.ts'
import { Workbench } from '../core/session/workbench.ts'
import type { SessionScope } from '../core/session/session-key.ts'
import { serverSessions } from '../core/session/monitor.ts'
import { streamResult } from '../core/session/stream.ts'
import { explain } from '../core/analysis/plans.ts'
import { tableStatsOf } from '../core/analysis/column-stats.ts'
import { CELL_CHARS, limitResult } from '../core/session/result-limits.ts'
import { reachable, tempDir, testConnections } from './helpers.ts'

const SLOW = 'select count(*) from range(100000000000) a'

function workbench(config: ConnectionConfig) {
  return new Workbench(async () => config)
}

test('timeout cancels the statement', async () => {
  const wb = workbench({ id: 'wb-timeout', name: 'duck', dialect: 'duckdb', file: ':memory:' })
  const started = performance.now()
  await assertRejects(
    () => wb.execute({ owner: 'tab', connectionId: 'wb-timeout' }, SLOW, 1, 1),
    Error,
    'did not finish within 1 s',
  )
  assert(performance.now() - started < 5_000, 'timeout took too long')
  assertEquals(
    (await wb.execute({ owner: 'tab', connectionId: 'wb-timeout' }, 'select 1 as x', 10, 1)).resultSets[0]!.rows,
    [[1]],
  )
  await wb.closeAll()
})

test('embedded databases have no session monitor', async () => {
  const wb = workbench({ id: 'wb-sessions', name: 'duck', dialect: 'duckdb', file: ':memory:' })
  const err = await assertRejects(() => serverSessions(wb, 'wb-sessions'), AppError)
  assertEquals(err.key, 'sessionsUnsupported')
  await wb.closeAll()
})

// The full result of a statement inside a script: the statement runs again in the tab session, without row limit.
test('a statement of a script can be run again for its full result', async () => {
  const wb = workbench({ id: 'wb-script', name: 'duck', dialect: 'duckdb', file: ':memory:' })
  const script = `SET VARIABLE anzahl = 300;\nSELECT range + 1 AS id FROM range(getvariable('anzahl'));`
  const shown = (await wb.execute({ owner: 'tab', connectionId: 'wb-script' }, script, 5, 10)).resultSets[0]!
  assertEquals(shown.rows.length, 5)
  assert(shown.truncated)
  const { from, to } = shown.statement!
  const rows: unknown[][] = []
  const sink = { columns() {}, rows: async (chunk: unknown[][]) => void rows.push(...chunk) }
  await streamResult(wb, { owner: 'tab', connectionId: 'wb-script' }, script.slice(from, to), sink)
  assertEquals(rows.length, 300)
  assertEquals(rows[299], ['300'])
  await wb.closeAll()
})

// "Export shown rows" of many rows reads them again from the database instead of sending them along (#163).
test('a stream with a limit writes only the first rows and leaves the session usable', async () => {
  const wb = workbench({ id: 'wb-limit', name: 'duck', dialect: 'duckdb', file: ':memory:' })
  const rows: unknown[][] = []
  const sink = { columns() {}, rows: async (chunk: unknown[][]) => void rows.push(...chunk) }
  await streamResult(
    wb,
    { owner: 'tab', connectionId: 'wb-limit' },
    'SELECT range AS id FROM range(100000)',
    sink,
    undefined,
    2500,
  )
  assertEquals(rows.length, 2500)
  assertEquals(rows[2499], ['2499'])
  assertEquals(
    (await wb.execute({ owner: 'tab', connectionId: 'wb-limit' }, 'select 1 as x', 10, 10)).resultSets[0]!.rows,
    [[1]],
  )
  await wb.closeAll()
})

// Long cells reach the editor cut; the full value stays on the server, fetched by the key of the cut cell (#163).
test('load more cuts long cells and keeps their full values', async () => {
  const wb = workbench({ id: 'wb-cut', name: 'duck', dialect: 'duckdb', file: ':memory:' })
  const sql = `SELECT range AS id, repeat('x', ${CELL_CHARS + 10}) AS v FROM range(5) ORDER BY id`
  const first = limitResult(wb.cells, 'tab', await wb.execute({ owner: 'tab', connectionId: 'wb-cut' }, sql, 2, 10))
    .resultSets[0]!
  assertEquals(
    first.cut?.map((c) => [c.row, c.column, c.length]),
    [
      [0, 1, CELL_CHARS + 10],
      [1, 1, CELL_CHARS + 10],
    ],
  )
  assertEquals((first.rows[0]![1] as string).length, CELL_CHARS)
  const page = await wb.loadMore({ owner: 'tab', connectionId: 'wb-cut' }, sql, 2, 2, 10)
  assertEquals(
    page.cut?.map((c) => c.row),
    [2, 3],
  )
  assertEquals(wb.cells.get('tab', page.cut![0]!.key), 'x'.repeat(CELL_CHARS + 10))
  await wb.closeAll()
})

// Loading more rows runs the statement again, skips the rows already shown and stops after the next page.
test('load more appends the next page of a truncated result', async () => {
  const wb = workbench({ id: 'wb-more', name: 'duck', dialect: 'duckdb', file: ':memory:' })
  const sql = 'SELECT range AS id FROM range(25000) ORDER BY id'
  const first = (await wb.execute({ owner: 'tab', connectionId: 'wb-more' }, sql, 10, 10)).resultSets[0]!
  assert(first.truncated)
  // Pages across the driver's stream batches.
  const page = await wb.loadMore({ owner: 'tab', connectionId: 'wb-more' }, sql, 10, 10_000, 10)
  assertEquals(page.rows.length, 10_000)
  assertEquals(page.rows[0], ['10'])
  assertEquals(page.rows.at(-1), ['10009'])
  assert(page.truncated)
  const last = await wb.loadMore({ owner: 'tab', connectionId: 'wb-more' }, sql, 20_000, 5_000, 10)
  assertEquals(last.rows.length, 5_000)
  assertEquals(last.rows.at(-1), ['24999'])
  assert(!last.truncated)
  const beyond = await wb.loadMore({ owner: 'tab', connectionId: 'wb-more' }, sql, 25_000, 10, 10)
  assertEquals(beyond, { rows: [], truncated: false })
  // The session is usable after an aborted stream.
  assertEquals(
    (await wb.execute({ owner: 'tab', connectionId: 'wb-more' }, 'select 1 as x', 10, 10)).resultSets[0]!.rows,
    [[1]],
  )
  await wb.closeAll()
})

test('load more reads on in the stream of the previous page instead of running the statement again', async () => {
  const wb = workbench({ id: 'wb-cursor', name: 'duck', dialect: 'duckdb', file: ':memory:' })
  await wb.execute({ owner: 'tab', connectionId: 'wb-cursor' }, 'create sequence s', 10, 10)
  // Each run of the statement draws new numbers from the sequence.
  const sql = `select nextval('s') as v from range(30)`
  const first = await wb.loadMore({ owner: 'tab', connectionId: 'wb-cursor' }, sql, 0, 10, 10)
  const second = await wb.loadMore({ owner: 'tab', connectionId: 'wb-cursor' }, sql, 10, 10, 10)
  assertEquals(Number(second.rows[0]![0]), Number(first.rows.at(-1)![0]) + 1)
  assert(second.truncated)
  // Another statement closes the cursor; the next page runs the statement again.
  await wb.execute({ owner: 'tab', connectionId: 'wb-cursor' }, 'select 1', 10, 10)
  const third = await wb.loadMore({ owner: 'tab', connectionId: 'wb-cursor' }, sql, 20, 10, 10)
  assert(Number(third.rows[0]![0]) > Number(second.rows.at(-1)![0]) + 1)
  assert(!third.truncated)
  await wb.closeAll()
})

test('load more refuses statements that are not read-only', async () => {
  const wb = workbench({ id: 'wb-more-write', name: 'duck', dialect: 'duckdb', file: ':memory:' })
  await wb.execute({ owner: 'tab', connectionId: 'wb-more-write' }, 'create table t (id int)', 10, 10)
  for (const sql of ['insert into t values (1) returning id', 'select 1; select 2']) {
    const err = await assertRejects(
      () => wb.loadMore({ owner: 'tab', connectionId: 'wb-more-write' }, sql, 0, 10, 10),
      AppError,
    )
    assertEquals(err.key, 'loadMoreReadOnly')
  }
  assertEquals(
    (await wb.execute({ owner: 'tab', connectionId: 'wb-more-write' }, 'select count(*) as n from t', 10, 10))
      .resultSets[0]!.rows,
    [['0']],
  )
  await wb.closeAll()
})

test('closing a tab cancels its statement', async () => {
  const wb = workbench({ id: 'wb-close', name: 'duck', dialect: 'duckdb', file: ':memory:' })
  const started = performance.now()
  const running = assertRejects(() => wb.execute({ owner: 'tab', connectionId: 'wb-close' }, SLOW, 1, 600))
  await new Promise((r) => setTimeout(r, 500))
  await wb.close('tab')
  await running
  assert(performance.now() - started < 5_000, 'cancel took too long')
  await wb.closeAll()
})

test('execute reports the transaction state, also on errors', async () => {
  const wb = workbench({ id: 'wb-tx', name: 'duck', dialect: 'duckdb', file: ':memory:' })
  assertEquals(wb.hasOpenTransaction('wb-tx'), false)
  assertEquals((await wb.execute({ owner: 'tab', connectionId: 'wb-tx' }, 'begin', 1, 10)).transaction, 'open')
  assertEquals(wb.hasOpenTransaction('wb-tx'), true)
  const err = await assertRejects(
    () => wb.execute({ owner: 'tab', connectionId: 'wb-tx' }, `select 'x'::int`, 1, 10),
    DbError,
  )
  assertEquals(err.transaction, 'failed')
  assertEquals((await wb.execute({ owner: 'tab', connectionId: 'wb-tx' }, 'rollback', 1, 10)).transaction, 'idle')
  assertEquals(wb.hasOpenTransaction('wb-tx'), false)
  await wb.closeAll()
})

// An idle session is pinged before its next statement; a lost one is replaced unless a transaction was open.
test('a session lost while idle is reopened, unless a transaction was open', async () => {
  const wb = workbench({ id: 'wb-lost', name: 'duck', dialect: 'duckdb', file: ':memory:' })
  const loseSession = async () => {
    const tabs = (wb as unknown as { tabs: Map<string, { session: Promise<{ close(): Promise<void> }> }> }).tabs
    await (await tabs.get(JSON.stringify(['tab', 'main']))!.session).close()
    setSystemTime(new Date(Date.now() + 60_000))
  }
  try {
    await wb.execute({ owner: 'tab', connectionId: 'wb-lost' }, 'create table t (id int)', 1, 10)
    await loseSession()
    const result = await wb.execute({ owner: 'tab', connectionId: 'wb-lost' }, 'select 1 as x', 1, 10)
    assert(result.reconnected)
    // A new in-memory database: the table of the lost session is gone.
    await assertRejects(() => wb.execute({ owner: 'tab', connectionId: 'wb-lost' }, 'select * from t', 1, 10), DbError)
    assert(!(await wb.execute({ owner: 'tab', connectionId: 'wb-lost' }, 'select 1 as x', 1, 10)).reconnected)

    await wb.execute({ owner: 'tab', connectionId: 'wb-lost' }, 'begin', 1, 10)
    await loseSession()
    const err = await assertRejects(
      () => wb.execute({ owner: 'tab', connectionId: 'wb-lost' }, 'select 1 as x', 1, 10),
      AppError,
    )
    assertEquals(err.key, 'connectionLostTransaction')
    const next = await wb.execute({ owner: 'tab', connectionId: 'wb-lost' }, 'select 1 as x', 1, 10)
    assertEquals([next.transaction, next.reconnected], ['idle', undefined])
  } finally {
    setSystemTime()
    await wb.closeAll()
  }
})

// The metadata session stays open while the tab session connects; before, the second connect hung forever
// once the first instance object had been garbage-collected.
test('duckdb: file reconnects after garbage collection', async () => {
  const dir = await tempDir()
  const config: ConnectionConfig = { id: 'wb-gc', name: 'duck', dialect: 'duckdb', file: join(dir, 'gc.duckdb') }
  const wb = workbench(config)
  await wb.introspect('wb-gc', { kind: 'schemas' })
  for (let i = 0; i < 5; i++) {
    Bun.gc(true)
    await new Promise((r) => setTimeout(r, 20))
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const hung = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error('connect hung')), 5_000)))
  try {
    assertEquals(
      (await Promise.race([wb.execute({ owner: 'tab', connectionId: 'wb-gc' }, 'select 1 as x', 10, 10), hung]))
        .resultSets[0]!.rows,
      [[1]],
    )
  } finally {
    clearTimeout(timer)
  }
  await wb.closeAll()
  await rm(dir, { recursive: true })
})

test('duckdb: read-only file', async () => {
  const dir = await tempDir()
  const file = join(dir, 'ro.duckdb')
  const config: ConnectionConfig = { id: 'wb-ro', name: 'duck', dialect: 'duckdb', file }
  const wb = workbench(config)
  await wb.execute({ owner: 'tab', connectionId: 'wb-ro' }, 'create table t as select 1 as x', 1, 10)
  // Switching an existing connection to read-only, as after editing it.
  await wb.closeConnection('wb-ro')
  config.readOnly = true
  assertEquals(
    (await wb.execute({ owner: 'tab', connectionId: 'wb-ro' }, 'select x from t', 10, 10)).resultSets[0]!.rows,
    [[1]],
  )
  await assertRejects(
    () => wb.execute({ owner: 'tab', connectionId: 'wb-ro' }, 'insert into t values (2)', 1, 10),
    Error,
    'read-only',
  )
  await wb.closeAll()
  await rm(dir, { recursive: true })
})

// DuckDB refuses a second configuration of a file it has open, so the read-only open shows the file was released.
test('duckdb: disconnect releases the file until connect', async () => {
  const dir = await tempDir()
  const file = join(dir, 'disconnect.duckdb')
  const wb = workbench({ id: 'wb-disc', name: 'duck', dialect: 'duckdb', file })
  await wb.execute({ owner: 'tab', connectionId: 'wb-disc' }, 'create table t as select 1 as x', 1, 10)
  await wb.introspect('wb-disc', { kind: 'schemas' })
  await wb.disconnect('wb-disc')
  const other = workbench({ id: 'wb-disc-other', name: 'duck', dialect: 'duckdb', file, readOnly: true })
  assertEquals(
    (await other.execute({ owner: 'tab', connectionId: 'wb-disc-other' }, 'select x from t', 10, 10)).resultSets[0]!
      .rows,
    [[1]],
  )
  await other.closeAll()
  const err = await assertRejects(() => wb.introspect('wb-disc', { kind: 'tables', schema: 'main' }), DbError)
  assertEquals(err.code, 'EDISCONNECTED')
  wb.connect('wb-disc')
  assertEquals(
    (await wb.execute({ owner: 'tab', connectionId: 'wb-disc' }, 'select x from t', 10, 10)).resultSets[0]!.rows,
    [[1]],
  )
  await wb.closeAll()
  await rm(dir, { recursive: true })
})

// The plan is taken in the tab's session, so it sees the session's temp table.
// DuckDB plans a table as "Empty Result" when its statistics rule out every row, so its table gets rows
// and the filter is one the statistics cannot decide.
// ClickHouse names no table in the plan of a temporary (Memory) table.
const explainCases: {
  config: ConnectionConfig
  create: string
  table: string
  analyze: boolean
  plan?: RegExp
  format?: PlanFormat
}[] = [
  {
    config: { id: 'wb-explain', name: 'duck', dialect: 'duckdb', file: ':memory:' },
    create: 'create temp table wb_explain_t as from (values (1), (3)) v(x)',
    table: 'wb_explain_t',
    analyze: true,
  },
  {
    config: testConnections.postgres,
    create: 'create temp table wb_explain_t (x int)',
    table: 'wb_explain_t',
    analyze: true,
    format: 'postgres',
  },
  {
    config: testConnections.mysql,
    create: 'create temporary table wb_explain_t (x int)',
    table: 'wb_explain_t',
    analyze: true,
    format: 'mysql',
  },
  {
    config: testConnections.mssql,
    create: 'create table #wb_explain_t (x int)',
    table: '#wb_explain_t',
    analyze: true,
    format: 'showplan',
  },
  {
    config: testConnections.clickhouse,
    create: 'create temporary table wb_explain_t (x Int32)',
    table: 'wb_explain_t',
    analyze: false,
    plan: /ReadFromMemoryStorage/,
  },
]

for (const c of explainCases) {
  const ignore = c.config.host ? !(await reachable(c.config)) : false
  test.skipIf(ignore)(`${c.config.dialect}: explain in the tab session`, async () => {
    const wb = workbench(c.config)
    const id = c.config.id
    await wb.execute({ owner: 'tab', connectionId: id }, c.create, 1, 10)
    const select = `select x from ${c.table} where x % 2 = 0;`
    const plan = await explain(wb, { owner: 'tab', connectionId: id }, select, false, 10)
    assertEquals(plan.format, c.format)
    if (c.format === 'showplan') assertMatch(plan.plan, /<ShowPlanXML/)
    else assertMatch(plan.plan, c.plan ?? /wb_explain_t/)
    if (c.analyze) {
      const actual = await explain(wb, { owner: 'tab', connectionId: id }, select, true, 10)
      assertEquals(actual.format, c.format)
      if (c.format === 'showplan') assertMatch(actual.plan, /<ShowPlanXML/)
      else assert(actual.plan.trim())
    }
    await assertRejects(
      () => explain(wb, { owner: 'tab', connectionId: id }, `insert into ${c.table} values (1)`, true, 10),
      Error,
      'read-only',
    )
    await assertRejects(
      () => explain(wb, { owner: 'tab', connectionId: id }, 'select 1; select 2', false, 10),
      Error,
      'single statement',
    )
    // SQL Server: SHOWPLAN and STATISTICS XML are switched off again, so statements run normally afterwards.
    await wb.execute({ owner: 'tab', connectionId: id }, `insert into ${c.table} values (2)`, 1, 10)
    assertEquals((await wb.execute({ owner: 'tab', connectionId: id }, select, 10, 10)).resultSets[0]!.rows, [[2]])
    await wb.closeAll()
  })
}

// A tab session is reopened when the tab runs in another database of the connection.
const databaseCases: { config: ConnectionConfig; current: string; other: string }[] = [
  { config: testConnections.postgres, current: 'select current_database()', other: 'postgres' },
  { config: testConnections.mysql, current: 'select database()', other: 'information_schema' },
  { config: testConnections.mssql, current: 'select db_name()', other: 'master' },
  { config: testConnections.clickhouse, current: 'select currentDatabase()', other: 'default' },
]

for (const c of databaseCases) {
  test.skipIf(!(await reachable(c.config)))(`${c.config.dialect}: switching the database`, async () => {
    const wb = workbench(c.config)
    const id = c.config.id
    const current = async (database?: string) =>
      (await wb.execute({ owner: 'tab', connectionId: id, database: database }, c.current, 1, 10)).resultSets[0]!
        .rows[0]![0]
    assertEquals(await current(), c.config.database)
    assertEquals(await current(c.other), c.other)
    assertEquals(await current(), c.config.database)
    const databases = (await wb.introspect(id, { kind: 'databases' })).map((d) => d.name)
    assert(databases.includes(c.config.database!), `databases: ${databases}`)
    await wb.closeAll()
  })
}

test('refreshing a table drops its cached indexes; DDL is never cached', async () => {
  const wb = workbench({ id: 'wb-cache', name: 'duck', dialect: 'duckdb', file: ':memory:' })
  const indexes = async () =>
    (await wb.introspect('wb-cache', { kind: 'indexes', schema: 'main', table: 't' })).map((i) => i.name)
  const ddl = () => wb.introspect('wb-cache', { kind: 'ddl', schema: 'main', name: 't', object: 'table' })
  await wb.execute({ owner: 'tab', connectionId: 'wb-cache' }, 'create table t (x int)', 1, 10)
  assertEquals(await indexes(), [])
  assert(!(await ddl()).includes('t_x'))
  await wb.execute({ owner: 'tab', connectionId: 'wb-cache' }, 'create index t_x on t (x)', 1, 10)
  assertEquals(await indexes(), [])
  assert((await ddl()).includes('t_x'))
  await wb.introspect('wb-cache', { kind: 'columns', schema: 'main', table: 't' }, true)
  assertEquals(await indexes(), ['t_x'])
  await wb.closeAll()
})

test('read-only: statement check refuses writes before they run', async () => {
  const dir = await tempDir()
  const config: ConnectionConfig = { id: 'wb-ro-check', name: 'lite', dialect: 'sqlite', file: join(dir, 'ro.sqlite') }
  const wb = workbench(config)
  await wb.execute({ owner: 'tab', connectionId: 'wb-ro-check' }, 'create table t (x int)', 1, 10)
  await wb.closeConnection('wb-ro-check')
  config.readOnly = true
  await wb.execute({ owner: 'tab', connectionId: 'wb-ro-check' }, 'select 1', 1, 10)
  await wb.execute({ owner: 'tab', connectionId: 'wb-ro-check' }, 'begin', 1, 10)
  await wb.execute({ owner: 'tab', connectionId: 'wb-ro-check' }, 'rollback', 1, 10)
  const sql = 'select 1;\nupdate t set x = 2'
  const err = await assertRejects(() => wb.execute({ owner: 'tab', connectionId: 'wb-ro-check' }, sql, 1, 10), DbError)
  assertEquals((err as AppError).key, 'readOnly')
  assertEquals(err.position, sql.indexOf('update'))
  await wb.closeAll()
  await rm(dir, { recursive: true })
})

test('duckdb: in-memory read-only connection reads and refuses writes', async () => {
  const wb = workbench({ id: 'wb-ro-mem', name: 'duck', dialect: 'duckdb', file: ':memory:', readOnly: true })
  assertEquals(
    (await wb.execute({ owner: 'tab', connectionId: 'wb-ro-mem' }, 'select 1 as x', 1, 10)).resultSets[0]!.rows,
    [[1]],
  )
  const err = await assertRejects(
    () => wb.execute({ owner: 'tab', connectionId: 'wb-ro-mem' }, 'create table t (x int)', 1, 10),
    DbError,
  )
  assertEquals((err as AppError).key, 'readOnly')
  await wb.closeAll()
})

/**
 * A workbench on fake sessions (numbered by opening order); `log` records what they were asked to do. Sessions in
 * `hung` never answer `hang`, introspection or `close`, not even after a cancel (network gone). `state.transaction` is
 * what their `transactionState` answers.
 */
function fakeWorkbench(
  lost = new Set<number>(),
  hung = new Set<number>(),
  state: { transaction: TransactionState } = { transaction: 'idle' },
) {
  const log: string[] = []
  let opened = 0
  const wb = workbench({ id: 'fake', name: 'fake', dialect: 'duckdb', file: ':memory:' })
  const connect = async (): Promise<Session> => {
    const n = ++opened
    let stop: (() => void) | undefined
    const answer = async <T>(result: T) => {
      log.push(`${n} introspect`)
      if (hung.has(n)) await new Promise(() => {})
      if (lost.has(n)) throw new DbError('connection reset', 'ECONNRESET')
      return result
    }
    return {
      execute(sql: string) {
        log.push(`${n} execute ${sql}`)
        if (sql === 'hang') return new Promise(() => {})
        if (sql !== 'slow') return Promise.resolve({ resultSets: [], durationMs: 0 })
        return new Promise((_, reject) => (stop = () => reject(new DbError('cancelled'))))
      },
      async cancel() {
        log.push(`${n} cancel`)
        stop?.()
      },
      async close() {
        log.push(`${n} close`)
        if (hung.has(n)) await new Promise(() => {})
      },
      async transactionState() {
        return state.transaction
      },
      // One table with one column, for the table statistics.
      catalog: {
        databases: () => answer([]),
        schemas: () => answer([]),
        tables: () => answer([{ name: 't', kind: 'table', rowEstimate: null }]),
        columns: () => answer([{ name: 'c', type: 'integer' }]),
        indexes: () => answer([]),
        routines: () => answer([]),
        foreignKeys: () => answer([]),
        ddl: () => answer(''),
      },
    } as unknown as Session
  }
  ;(wb as unknown as { connector: { connect: typeof connect } }).connector = { connect }
  return { wb, log }
}

test('an idle tab session is closed, the next statement reports a new session', async () => {
  const { wb, log } = fakeWorkbench()
  jest.useFakeTimers()
  try {
    await wb.execute({ owner: 'tab', connectionId: 'fake' }, 'select 1', 10, 600)
    jest.advanceTimersByTime(60 * 60_000 + 1)
  } finally {
    jest.useRealTimers()
  }
  await new Promise((r) => setTimeout(r, 10))
  assertEquals(log, ['1 execute select 1', '1 close'])
  assertEquals((await wb.execute({ owner: 'tab', connectionId: 'fake' }, 'select 2', 10, 600)).reconnected, true)
  assertEquals((await wb.execute({ owner: 'tab', connectionId: 'fake' }, 'select 3', 10, 600)).reconnected, undefined)
  assertEquals(log.slice(2), ['2 execute select 2', '2 execute select 3'])
  await wb.closeAll()
})

test('an idle tab session with an open transaction stays open', async () => {
  const { wb, log } = fakeWorkbench(undefined, undefined, { transaction: 'open' })
  jest.useFakeTimers()
  try {
    await wb.execute({ owner: 'tab', connectionId: 'fake' }, 'begin', 10, 600)
    jest.advanceTimersByTime(2 * 60 * 60_000)
  } finally {
    jest.useRealTimers()
  }
  await new Promise((r) => setTimeout(r, 10))
  assertEquals(log, ['1 execute begin'])
  assertEquals(wb.openTransactions(), 1)
  await wb.closeAll()
})

test('closing the tabs of a window that is gone reports a rolled back transaction on next use', async () => {
  const state: { transaction: TransactionState } = { transaction: 'open' }
  const { wb, log } = fakeWorkbench(undefined, undefined, state)
  await wb.execute({ owner: 'tx', connectionId: 'fake' }, 'begin', 10, 600)
  state.transaction = 'idle'
  await wb.execute({ owner: 'plain', connectionId: 'fake' }, 'select 1', 10, 600)
  await wb.closeTabs(['tx', 'plain', 'unknown'])
  assertEquals(log, ['1 execute begin', '2 execute select 1', '1 close', '2 close'])
  assertEquals(wb.openTransactions(), 0)
  const err = await assertRejects(() => wb.execute({ owner: 'tx', connectionId: 'fake' }, 'commit', 10, 600), AppError)
  assertEquals(err.key, 'tabSessionClosedTransaction')
  // Reported once: the next statement runs in a new session.
  assertEquals((await wb.execute({ owner: 'tx', connectionId: 'fake' }, 'select 2', 10, 600)).reconnected, undefined)
  assertEquals((await wb.execute({ owner: 'plain', connectionId: 'fake' }, 'select 3', 10, 600)).reconnected, true)
  await wb.closeAll()
})

test('switching the database of a tab cancels its running statement before closing the session', async () => {
  const { wb, log } = fakeWorkbench()
  const running = assertRejects(() => wb.execute({ owner: 'tab', connectionId: 'fake' }, 'slow', 10, 600))
  await new Promise((r) => setTimeout(r, 10))
  await wb.execute({ owner: 'tab', connectionId: 'fake', database: 'other' }, 'select 1', 10, 600)
  await running
  assertEquals(log, ['1 execute slow', '1 cancel', '1 close', '2 execute select 1'])
  await wb.closeAll()
})

// Saving, deleting or disconnecting a connection closes its tabs (closeConnection).
test('closing the sessions of a connection cancels a running statement before closing', async () => {
  const { wb, log } = fakeWorkbench()
  const running = assertRejects(() => wb.execute({ owner: 'tab', connectionId: 'fake' }, 'slow', 10, 600))
  await new Promise((r) => setTimeout(r, 10))
  await wb.closeConnection('fake')
  await running
  assertEquals(log, ['1 execute slow', '1 cancel', '1 close'])
})

test('cancel and close reach every session of an owner, and only those', async () => {
  const { wb, log } = fakeWorkbench()
  const settle = () => new Promise((r) => setTimeout(r, 10))
  const job = { connectionId: 'fake', owner: 'job' }
  const source = assertRejects(() => wb.execute({ ...job, purpose: 'source' }, 'slow', 10, 600))
  await settle()
  const target = assertRejects(() => wb.execute({ ...job, purpose: 'target' }, 'slow', 10, 600))
  await settle()
  const tab = assertRejects(() => wb.execute({ connectionId: 'fake', owner: 'tab' }, 'slow', 10, 600))
  await settle()
  await wb.cancel('job')
  await Promise.all([source, target])
  assertEquals(log.splice(0), ['1 execute slow', '2 execute slow', '3 execute slow', '1 cancel', '2 cancel'])
  await wb.close('job', 'source')
  assertEquals(log.splice(0), ['1 close'])
  await wb.close('job')
  assertEquals(log.splice(0), ['2 close'])
  await wb.close('tab')
  await tab
  assertEquals(log.splice(0), ['3 cancel', '3 close'])
  await wb.closeAll()
})

test('sessions of the MCP scope use its configuration, cache and closing of their own', async () => {
  const { wb, log } = fakeWorkbench()
  const scopes = new Set<SessionScope>()
  const resolver = wb as unknown as { resolveConfig(id: string, scope: SessionScope): Promise<ConnectionConfig> }
  const resolve = resolver.resolveConfig
  resolver.resolveConfig = (id, scope) => {
    scopes.add(scope)
    return resolve(id, scope)
  }
  await wb.execute({ connectionId: 'fake', owner: 'tab' }, 'select 1', 10, 600)
  await wb.execute({ connectionId: 'fake', scope: 'mcp', owner: 'call' }, 'select 2', 10, 600)
  assertEquals([...scopes], ['ui', 'mcp'])
  // The same request in both scopes: two metadata sessions, two cache entries.
  await wb.introspect('fake', { kind: 'schemas' })
  await wb.introspect('fake', { kind: 'schemas' }, false, undefined, 'mcp')
  await wb.introspect('fake', { kind: 'schemas' }, false, undefined, 'mcp')
  assertEquals(log.splice(0), ['1 execute select 1', '2 execute select 2', '3 introspect', '4 introspect'])
  await wb.closeConnection('fake', 'mcp')
  assertEquals(log.splice(0).sort(), ['2 close', '4 close'])
  await wb.execute({ connectionId: 'fake', owner: 'tab' }, 'select 3', 10, 600)
  await wb.introspect('fake', { kind: 'schemas' })
  assertEquals(log.splice(0), ['1 execute select 3'])
  // A tab that changes its scope gets a new session.
  await wb.execute({ connectionId: 'fake', scope: 'mcp', owner: 'tab' }, 'select 4', 10, 600)
  assertEquals(log.splice(0), ['1 close', '5 execute select 4'])
  await wb.closeAll()
})

test('an idle metadata session is closed, the next introspection opens a new one', async () => {
  const { wb, log } = fakeWorkbench()
  jest.useFakeTimers()
  try {
    await wb.introspect('fake', { kind: 'schemas' })
    jest.advanceTimersByTime(10 * 60_000 + 1)
    await Promise.resolve()
    assertEquals(log, ['1 introspect', '1 close'])
  } finally {
    jest.useRealTimers()
  }
  await wb.introspect('fake', { kind: 'schemas' }, true)
  assertEquals(log.at(-1), '2 introspect')
  await wb.closeAll()
})

// After sleep the idle timer may not have fired yet.
test('a metadata session idle past the limit is replaced on its next use', async () => {
  const { wb, log } = fakeWorkbench()
  try {
    await wb.introspect('fake', { kind: 'schemas' })
    setSystemTime(new Date(Date.now() + 11 * 60_000))
    await wb.introspect('fake', { kind: 'schemas' }, true)
    assertEquals(log, ['1 introspect', '1 close', '2 introspect'])
  } finally {
    setSystemTime()
    await wb.closeAll()
  }
})

test('introspection that finds the connection lost runs once more in a new session', async () => {
  const { wb, log } = fakeWorkbench(new Set([1]))
  assertEquals(await wb.introspect('fake', { kind: 'schemas' }), [])
  assertEquals(log, ['1 introspect', '1 close', '2 introspect'])
  await wb.closeAll()
  // Only once: a second lost connection is reported.
  const twice = fakeWorkbench(new Set([1, 2]))
  await assertRejects(() => twice.wb.introspect('fake', { kind: 'schemas' }), DbError)
  await twice.wb.closeAll()
})

// Abandoned by the column profile: skipped once its turn comes, so the introspection queued behind it is not held up.
test('table statistics abandoned while waiting on the metadata session do not run', async () => {
  const { wb, log } = fakeWorkbench()
  let release!: () => void
  const busy = wb.metadata('fake', undefined, () => new Promise<void>((r) => (release = r)))
  const controller = new AbortController()
  const stats = assertRejects(() => tableStatsOf(wb, { connectionId: 'fake' }, 'main', 't', controller.signal))
  await new Promise((r) => setTimeout(r, 10))
  controller.abort()
  release()
  await busy
  await stats
  assert(!log.some((l) => l.includes('execute')), log.join(', '))
  // Not abandoned, the statistics read their sample.
  await tableStatsOf(wb, { connectionId: 'fake' }, 'main', 't').catch(() => {})
  assert(
    log.some((l) => l.includes('execute')),
    log.join(', '),
  )
  await wb.closeAll()
})

test('two runs that switch the connection of a tab do not leave a session behind', async () => {
  const configs: Record<string, ConnectionConfig> = {
    'wb-a': { id: 'wb-a', name: 'a', dialect: 'duckdb', file: ':memory:' },
    'wb-b': { id: 'wb-b', name: 'b', dialect: 'duckdb', file: ':memory:' },
  }
  const wb = new Workbench(async (id) => configs[id]!)
  await wb.execute({ owner: 'tab', connectionId: 'wb-a' }, 'select 1', 1, 10)
  const runs = await Promise.allSettled([
    wb.execute({ owner: 'tab', connectionId: 'wb-b' }, 'select 1', 1, 10),
    wb.execute({ owner: 'tab', connectionId: 'wb-b' }, 'select 1', 1, 10),
  ])
  const refused = runs.filter((r) => r.status === 'rejected')
  assertEquals(refused.length, 1)
  assertEquals(((refused[0] as PromiseRejectedResult).reason as AppError).key, 'busy')
  await wb.closeAll()
})

/** Advances fake timers by `ms` in steps, letting the promises in between settle. */
async function advance(ms: number) {
  for (let t = 0; t < ms; t += 100) {
    jest.advanceTimersByTime(100)
    for (let i = 0; i < 20; i++) await Promise.resolve()
  }
}

test('a statement that does not settle after its cancel frees the tab and drops its session', async () => {
  const { wb, log } = fakeWorkbench(new Set(), new Set([1]))
  jest.useFakeTimers()
  try {
    const running = wb.execute({ owner: 'tab', connectionId: 'fake' }, 'hang', 10, 1).catch((e) => e)
    // Timeout, grace after the cancel, time given to close.
    await advance(1_000 + 5_000 + 3_000 + 1_000)
    const err = (await running) as AppError
    assertEquals([err.key, err.code], ['timeoutLost', 'ECONNLOST'])
    assertEquals(log, ['1 execute hang', '1 cancel', '1 close'])
  } finally {
    jest.useRealTimers()
  }
  await wb.execute({ owner: 'tab', connectionId: 'fake' }, 'select 1', 10, 1)
  assertEquals(log.at(-1), '2 execute select 1')
  await wb.closeAll()
})

test('introspection that does not settle is given up and the metadata queue goes on', async () => {
  const { wb, log } = fakeWorkbench(new Set(), new Set([1]))
  jest.useFakeTimers()
  try {
    const first = wb.introspect('fake', { kind: 'schemas' }).catch((e) => e)
    const queued = wb.introspect('fake', { kind: 'tables', schema: 'main' })
    await advance(120_000 + 5_000 + 3_000 + 1_000)
    assertEquals(((await first) as AppError).code, 'ECONNLOST')
    // Not retried: it would only hang again.
    assertEquals(await queued, [{ name: 't', kind: 'table', rowEstimate: null }])
    assertEquals(log, ['1 introspect', '1 cancel', '1 close', '2 introspect'])
  } finally {
    jest.useRealTimers()
  }
  await wb.closeAll()
})
