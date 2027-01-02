// Read-only queries of MCP clients (core/mcp/read.ts): SQL check, read-only guard, masked errors and size limits
import { afterAll, beforeAll, test } from 'bun:test'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { assert, assertEquals, assertMatch, assertRejects } from './assert.ts'
import { tempDir } from './helpers.ts'
import { AppError, type ConnectionConfig, DbError } from '../core/types/index.ts'
import { Workbench } from '../core/session/workbench.ts'
import type { ConnectionSummary } from '../core/connections/store.ts'
import { checkRead, guarded, type ReadAudit, type ReadContext, readQuery } from '../core/mcp/read.ts'
import { defaultMaskRules, type MaskOptions } from '../core/mcp/masking.ts'
import { MCP_ANSWER_CHARS } from '../core/mcp/limits.ts'

let dir: string
const configs: Record<string, ConnectionConfig> = {}
const wb = new Workbench(async (id) => configs[id]!)

const summary = { hasPassword: false, hasSshSecret: false, hasMcpPassword: false }
const lite: ConnectionSummary = { id: 'read-lite', name: 'lite', dialect: 'sqlite', file: '', ...summary }
const duck: ConnectionSummary = { id: 'read-duck', name: 'duck', dialect: 'duckdb', file: '', ...summary }

beforeAll(async () => {
  dir = await tempDir()
  lite.file = join(dir, 'read.sqlite')
  duck.file = join(dir, 'read.duckdb')
  for (const c of [lite, duck]) {
    configs[c.id] = c
    await wb.execute({ owner: 'setup', connectionId: c.id }, 'create table customers (id int, email text)', 1, 10)
    await wb.execute(
      { owner: 'setup', connectionId: c.id },
      "insert into customers values (1, 'jane@example.com')",
      1,
      10,
    )
    await wb.close('setup')
  }
})

afterAll(async () => {
  await wb.closeAll()
  await rm(dir, { recursive: true })
})

const maskOptions = async (_: unknown, source?: MaskOptions['source']): Promise<MaskOptions> => ({
  rules: defaultMaskRules,
  hash: (text) => `h(${text})`,
  source,
})

function context(masks: boolean, audit: ReadAudit = {}): ReadContext {
  return { workbench: wb, scope: () => 'ui', masks: () => masks, maskOptions, audit }
}

test('mcp read: only one SELECT or WITH statement passes the check, refused SQL is still audited', async () => {
  for (const sql of [
    "insert into customers values (2, 'x')",
    'delete from customers',
    'drop table customers',
    'select 1; delete from customers',
    'with d as (delete from customers returning *) select * from d',
  ]) {
    const audit: ReadAudit = {}
    const e = await assertRejects(() => checkRead(context(false, audit), lite, sql), AppError)
    assertEquals(e.message, 'Only a single SELECT or WITH statement is allowed.')
    assertEquals(audit.sql, sql)
  }
  assertEquals(await checkRead(context(false), lite, 'with x as (select 1) select * from x'), undefined)
})

test('mcp read: under masking, masked columns and whole rows are refused before the query runs', async () => {
  const e = await assertRejects(() => checkRead(context(true), lite, 'select email from customers'), AppError)
  assertMatch(e.message, /masked columns: email\. Masked columns contain personal data/)
  await assertRejects(() => checkRead(context(true), duck, 'select c::text from customers c'), AppError, 'whole rows')
  assert(await checkRead(context(true), lite, 'select id from customers'))
  for (const sql of [
    'select trim(both from email) as x from customers',
    "select 'a' as x, 'b' as y where false union all select * from customers",
    'with t(a, b) as (select * from customers) select b from t',
  ]) {
    await assertRejects(() => checkRead(context(true), lite, sql), AppError, 'Masked columns')
  }
})

test('mcp read: the read-only guard refuses writes that pass by the check', async () => {
  const insert = "insert into customers values (2, 'x')"
  const e = await assertRejects(
    () => guarded(context(false), lite, undefined, (key) => wb.execute(key, insert, 1, 10)),
    DbError,
  )
  assertMatch(e.message, /readonly|read-only|query_only/i)
  assertMatch(e.message, /Write SQL in the dialect 'sqlite'/)
  // DuckDB's guard is a transaction that is rolled back when the tab closes.
  await guarded(context(false), duck, undefined, (key) => wb.execute(key, insert, 1, 10))
  const rows = await readQuery(context(false), duck, 'select count(*) as n from customers', 10)
  assertEquals(rows.resultSets[0]!.rows, [['1']])
})

test('mcp read: under masking, the message of a refused statement is withheld', async () => {
  const sql = "select cast('jane@example.com' as int)"
  const plain = await assertRejects(() => readQuery(context(false), duck, sql, 10), DbError)
  assertMatch(plain.message, /jane@example\.com/)
  const masked = await assertRejects(() => readQuery(context(true), duck, sql, 10), DbError)
  assert(!masked.message.includes('jane'), masked.message)
  assertMatch(masked.message, /The database refused the query \(error code .+\)\. Its message is withheld/)
  assertMatch(masked.message, /Write SQL in the dialect 'duckdb'/)
})

test('mcp read: the guarded call runs in a session of the MCP scope, closed afterwards', async () => {
  const key = await guarded(context(false), duck, undefined, async (key) => key)
  assertEquals(key.scope, 'mcp')
  assertEquals(key.connectionId, duck.id)
  const tabs = (wb as unknown as { tabs: Map<string, { owner: string }> }).tabs
  assert(![...tabs.values()].some((t) => t.owner === key.owner))
})

test('mcp read: errors of the session before the statement keep their message under masking', async () => {
  const disconnected: ReadContext = {
    ...context(true),
    scope: () => {
      throw new AppError('disconnected', 'The connection is disconnected.', { code: 'EDISCONNECTED' })
    },
  }
  const e = await assertRejects(() => readQuery(disconnected, duck, 'select 1', 10), AppError)
  assertEquals(e.key, 'disconnected')
  assertMatch(e.message, /^The connection is disconnected\. Write SQL/)
})

test('mcp read: results are masked and the audit entry gets row count and masked columns', async () => {
  const audit: ReadAudit = {}
  const result = await readQuery(context(true, audit), lite, 'select * from customers', 10)
  assertEquals(result.resultSets[0]!.rows, [[1, 'j***@example.com']])
  assertEquals(audit, { sql: 'select * from customers', rowCount: 1, masked: ['email'] })
})

test('mcp read: rows past the size limit of an answer are left out, long cells cut', async () => {
  const audit: ReadAudit = {}
  const sql = `select repeat('x', 200000) as t from range(20)`
  const result = await readQuery(context(false, audit), duck, sql, 100)
  const set = result.resultSets[0]!
  assert(result.sizeLimited)
  assert(set.truncated)
  assert(set.rows.length < 20 && set.rows.length > 0)
  assert(JSON.stringify(set.rows).length <= MCP_ANSWER_CHARS + 200_000)
  assertMatch(String(set.rows[0]![0]), /… \[cut, 200000 characters in all\]$/)
  assertEquals(audit.rowCount, 20)
})
