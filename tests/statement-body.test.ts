// Body of the statement requests of a tab (core/session/statement-body.ts): defaults, clamps and error messages
import { test } from 'bun:test'
import { statementBody } from '../core/session/statement-body.ts'
import { assertEquals } from './assert.ts'

const message = (body: unknown) => statementBody.safeParse(body).error?.issues[0]?.message

test('timeout and row limit are clamped, an empty database is the default', () => {
  assertEquals(statementBody.parse({ connectionId: 'c', sql: 'select 1', database: '' }), {
    connectionId: 'c',
    sql: 'select 1',
    database: undefined,
    params: undefined,
    timeout: 60,
    rowLimit: 200,
  })
  const b = statementBody.parse({
    connectionId: 'c',
    sql: 'x',
    timeout: 1e9,
    rowLimit: 0.5,
    database: 'db',
    params: null,
  })
  assertEquals([b.timeout, b.rowLimit, b.database, b.params], [86_400, 1, 'db', undefined])
  assertEquals(statementBody.parse({ connectionId: 'c', sql: 'x', timeout: '30', rowLimit: -5 }).timeout, 30)
})

test('connectionId and sql are required; database and params are checked', () => {
  for (const body of [{}, { connectionId: 'c' }, { connectionId: 1, sql: 'x' }, { connectionId: 'c', sql: '  ' }]) {
    assertEquals(message(body), 'connectionId and sql are required')
  }
  assertEquals(message({ connectionId: 'c', sql: 'x', database: 1 }), 'Invalid database')
  for (const params of [[], { a: null }, { a: { type: 'blob', value: 'x' } }, { a: { type: 'text', value: 1 } }]) {
    assertEquals(message({ connectionId: 'c', sql: 'x', params }), 'Invalid params')
  }
  const params = { a: { type: 'number', value: '1' }, b: { type: 'text', value: null } }
  assertEquals(statementBody.parse({ connectionId: 'c', sql: 'x', params }).params, params)
})
