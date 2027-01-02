// Two changes to one connection at the same time both stay stored (routes under server/api, with Nitro stubbed)
import { afterAll, beforeAll, test } from 'bun:test'
import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ConnectionStore } from '../core/connections/store.ts'
import { assertEquals } from './assert.ts'
import { httpErrorOf, serverGlobals, tempDir } from './helpers.ts'

type Route = (event: { id?: string; body: unknown }) => Promise<unknown>

let dir: string
let store: ConnectionStore
const routes: Record<'variables' | 'masking' | 'files', Route> = {} as never

beforeAll(async () => {
  dir = await tempDir()
  store = new ConnectionStore(dir, null)
  serverGlobals()
  Object.assign(globalThis, {
    store,
    defineEventHandler: (handler: Route) => handler,
    getRouterParam: (event: { id: string }) => event.id,
    readBodyWith: async (event: { body: unknown }) => event.body,
    dbCall: <T>(fn: () => Promise<T>) => fn(),
    secrets: { resolveConfig: async <T>(config: T) => config },
    workbench: { introspect: async () => [] },
  })
  // Through a variable, so that type checking (tsconfig.bun.json) does not follow it into the Nitro sources.
  for (const [name, path] of Object.entries({
    variables: '../server/api/connections/[id]/variables.post.ts',
    masking: '../server/api/connections/[id]/masking.post.ts',
    files: '../server/api/files/query.post.ts',
  })) {
    routes[name as keyof typeof routes] = ((await import(path)) as { default: Route }).default
  }
})

afterAll(() => rm(dir, { recursive: true, force: true }))

test('variables and masked columns saved at the same time are all kept', async () => {
  await store.save({ id: 'c1', name: 'c', dialect: 'postgres', password: 'geheim' })
  await Promise.all([
    routes.variables({ id: 'c1', body: { variables: { a: { value: '1' } } } }),
    routes.variables({ id: 'c1', body: { variables: { b: { value: '2' } } } }),
    routes.masking({ id: 'c1', body: { maskColumns: ['email'] } }),
  ])
  const saved = await store.get('c1')
  assertEquals(saved.variables, { a: { value: '1' }, b: { value: '2' } })
  assertEquals(saved.maskColumns, ['email'])
  assertEquals(saved.password, 'geheim')
})

test('files added to a files connection at the same time are all kept', async () => {
  await store.save({ id: 'f1', name: 'Files', dialect: 'files', auth: 'none', sources: [] })
  const sources = ['one.csv', 'two.csv'].map((name) => join(dir, name))
  for (const source of sources) await writeFile(source, 'x\n1\n')
  await Promise.all(sources.map((source) => routes.files({ body: { connectionId: 'f1', sources: [source] } })))
  assertEquals((await store.get('f1')).sources?.toSorted(), sources)
})

test('a change to an unknown connection answers 404', async () => {
  const { statusCode } = await httpErrorOf(() => routes.variables({ id: 'nope', body: { variables: {} } }))
  assertEquals(statusCode, 404)
})
