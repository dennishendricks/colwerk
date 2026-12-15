// PostgreSQL driver without a database: pg's code-less errors of a connection that is gone count as a lost connection.
import { test } from 'bun:test'
import { assert, assertEquals } from './assert.ts'
import { wrap } from '../engines/postgres/driver.ts'
import { CONNECTION_LOST } from '../core/session/utils.ts'

test('pg errors of a connection that is gone count as lost, others keep their code', () => {
  for (const message of [
    'Connection terminated unexpectedly',
    'Connection terminated',
    'Client has encountered a connection error and is not queryable',
    'Client was closed and is not queryable',
  ]) {
    assert(CONNECTION_LOST.has(wrap(new Error(message)).code ?? ''), message)
  }
  assertEquals(wrap(Object.assign(new Error('syntax error'), { code: '42601' })).code, '42601')
  assertEquals(wrap(new Error('something else')).code, undefined)
})
