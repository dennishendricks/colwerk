// Import jobs and source validation of server/utils/imports.ts, with the Nitro auto-imports stubbed
import { test } from 'bun:test'
import { assertEquals } from './assert.ts'
import { httpErrorOf, serverGlobals } from './helpers.ts'

serverGlobals({ pg: { dialect: 'postgres' }, onelake: { dialect: 'onelake' } })

interface Job {
  progress: { read: number; inserted: number; updated: number; failed: number }
  abort: AbortController
}

// Through a variable, so that type checking (tsconfig.bun.json) does not follow it into the Nitro sources.
const path = '../server/utils/imports.ts'
const { startJob, progressOf, cancelJob, finishJob, parseSource, sourceDialect } = (await import(path)) as {
  startJob(id: string): Job
  progressOf(id: string): Job['progress'] | undefined
  cancelJob(id: string): void
  finishJob(id: string): void
  parseSource(value: unknown): Record<string, unknown>
  sourceDialect(source: unknown): Promise<string>
}

test('a job is listed with its progress until it finishes; the same id cannot run twice', async () => {
  const job = startJob('j1')
  assertEquals(job.progress, { read: 0, inserted: 0, updated: 0, failed: 0 })
  job.progress.read = 5
  assertEquals(progressOf('j1')?.read, 5)
  assertEquals((await httpErrorOf(() => startJob('j1'))).statusCode, 409)
  finishJob('j1')
  assertEquals(progressOf('j1'), undefined)
  finishJob('j1')
  startJob('j1')
  finishJob('j1')
})

test('cancelling aborts the job with a message; unknown ids are ignored', () => {
  const job = startJob('j2')
  cancelJob('j2')
  assertEquals(job.abort.signal.aborted, true)
  assertEquals((job.abort.signal.reason as Error).message, 'Import was cancelled')
  finishJob('j2')
  cancelJob('unknown')
})

test('sources are checked for their shape', async () => {
  assertEquals(parseSource({ kind: 'file', path: '/data/a.csv' }), { kind: 'file', path: '/data/a.csv' })
  assertEquals(parseSource({ kind: 'table', connectionId: 'pg', schema: 'public', table: 't', database: 'other' }), {
    kind: 'table',
    connectionId: 'pg',
    schema: 'public',
    table: 't',
    database: 'other',
  })
  assertEquals(parseSource({ kind: 'query', connectionId: 'pg', sql: 'select 1', database: '' }), {
    kind: 'query',
    connectionId: 'pg',
    sql: 'select 1',
    database: undefined,
  })
  for (const invalid of [
    undefined,
    null,
    {},
    { kind: 'file', path: 'relative/a.csv' },
    { kind: 'file', path: '' },
    { kind: 'table', connectionId: 'pg', schema: 'public' },
    { kind: 'query', connectionId: 'pg', sql: '' },
    { kind: 'query', connectionId: 'pg', sql: 1 },
    { kind: 'url', path: '/data/a.csv' },
  ]) {
    assertEquals(await httpErrorOf(() => parseSource(invalid)), {
      statusCode: 400,
      message: 'Invalid import source',
      data: undefined,
    })
  }
  assertEquals(
    (await httpErrorOf(() => parseSource({ kind: 'query', connectionId: 'pg', sql: 'x', database: 1 }))).message,
    'Invalid database',
  )
})

test('the source dialect is DuckDB for files, otherwise the SQL dialect of the connection', async () => {
  assertEquals(await sourceDialect({ kind: 'file', path: '/a.csv' }), 'duckdb')
  assertEquals(await sourceDialect({ kind: 'table', connectionId: 'pg', schema: 's', table: 't' }), 'postgres')
  assertEquals(await sourceDialect({ kind: 'query', connectionId: 'onelake', sql: 'select 1' }), 'duckdb')
})
