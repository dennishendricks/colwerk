// Introspection cache of the workbench: which entries a refresh drops, failed loads and the size limit
import { test } from 'bun:test'
import { assertEquals, assertRejects } from './assert.ts'
import { IntrospectionCache } from '../core/session/introspection-cache.ts'
import type { IntrospectRequest } from '../core/types/index.ts'

const requests: IntrospectRequest[] = [
  { kind: 'databases' },
  { kind: 'schemas' },
  { kind: 'tables', schema: 'a' },
  { kind: 'columns', schema: 'a', table: 't' },
  { kind: 'indexes', schema: 'a', table: 't' },
  { kind: 'foreignKeys', schema: 'a', table: 't' },
  { kind: 'columns', schema: 'a', table: 'u' },
  { kind: 'routines', schema: 'a' },
  { kind: 'sequences', schema: 'a' },
  { kind: 'tables', schema: 'b' },
]

const label = (r: IntrospectRequest) => [r.kind, 'schema' in r ? r.schema : '', 'table' in r ? r.table : ''].join(':')

/** Fills the cache for connection `c1` (database `db`) and `c2`; returns the labels a later `get` loads again. */
async function reloadedAfter(drop: (cache: IntrospectionCache) => void): Promise<string[]> {
  const cache = new IntrospectionCache()
  for (const r of requests) {
    await cache.get('c1', 'db', r, async () => 0)
    await cache.get('c2', 'db', r, async () => 0)
  }
  drop(cache)
  const loaded: string[] = []
  for (const r of requests) await cache.get('c1', 'db', r, async () => loaded.push(label(r)))
  for (const r of requests) await cache.get('c2', 'db', r, async () => loaded.push(`c2 ${label(r)}`))
  return loaded
}

test('introspection-cache: a cached result is not loaded again', async () => {
  assertEquals(await reloadedAfter(() => {}), [])
})

test('introspection-cache: dropping a connection drops all its entries, not those of others', async () => {
  assertEquals(await reloadedAfter((c) => c.invalidate('c1')), requests.map(label))
})

test('introspection-cache: refreshing the schemas drops the whole database', async () => {
  assertEquals(await reloadedAfter((c) => c.invalidate('c1', { kind: 'schemas' }, 'db')), requests.map(label))
  // Another database of the connection keeps its entries.
  assertEquals(await reloadedAfter((c) => c.invalidate('c1', { kind: 'schemas' }, 'other')), [])
})

test('introspection-cache: refreshing the tables of a schema drops everything in it', async () => {
  assertEquals(await reloadedAfter((c) => c.invalidate('c1', { kind: 'tables', schema: 'a' }, 'db')), [
    'tables:a:',
    'columns:a:t',
    'indexes:a:t',
    'foreignKeys:a:t',
    'columns:a:u',
    'routines:a:',
    'sequences:a:',
  ])
})

test('introspection-cache: refreshing a table drops its columns, indexes and foreign keys', async () => {
  assertEquals(await reloadedAfter((c) => c.invalidate('c1', { kind: 'columns', schema: 'a', table: 't' }, 'db')), [
    'columns:a:t',
    'indexes:a:t',
    'foreignKeys:a:t',
  ])
  assertEquals(await reloadedAfter((c) => c.invalidate('c1', { kind: 'indexes', schema: 'a', table: 't' }, 'db')), [
    'indexes:a:t',
  ])
  assertEquals(await reloadedAfter((c) => c.invalidate('c1', { kind: 'databases' }, 'db')), ['databases::'])
  assertEquals(await reloadedAfter((c) => c.invalidate('c1', { kind: 'sequences', schema: 'a' }, 'db')), [
    'sequences:a:',
  ])
})

test('introspection-cache: a failed load is not kept, a newer load in its place is', async () => {
  const cache = new IntrospectionCache()
  const request: IntrospectRequest = { kind: 'schemas' }
  await assertRejects(() => cache.get('c', undefined, request, () => Promise.reject(new Error('x'))))
  assertEquals(await cache.get('c', undefined, request, async () => 1), 1)

  // A load dropped by a refresh fails only after the next load took its place.
  let fail!: (e: Error) => void
  const first = cache.get('c', 'db', request, () => new Promise((_, reject) => (fail = reject)))
  cache.invalidate('c')
  assertEquals(await cache.get('c', 'db', request, async () => 2), 2)
  fail(new Error('x'))
  await assertRejects(() => first)
  assertEquals(await cache.get('c', 'db', request, async () => 3), 2)
})

test('introspection-cache: beyond the limit the entry used least recently goes', async () => {
  const cache = new IntrospectionCache(2)
  const r = (schema: string): IntrospectRequest => ({ kind: 'tables', schema })
  await cache.get('c', undefined, r('a'), async () => 'a')
  await cache.get('c', undefined, r('b'), async () => 'b')
  await cache.get('c', undefined, r('a'), async () => 'a2')
  await cache.get('c', undefined, r('c'), async () => 'c')
  assertEquals(await cache.get('c', undefined, r('a'), async () => 'a3'), 'a')
  assertEquals(await cache.get('c', undefined, r('b'), async () => 'b2'), 'b2')
})
