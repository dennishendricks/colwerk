// Connector against an in-process SSH server: tunnels shared per key, counted per session and closed with the last
import { afterAll, beforeAll, test } from 'bun:test'
import { join } from 'node:path'
import { type Connection, Server, utils } from 'ssh2'
import { Connector } from '../core/session/connector.ts'
import { releasing } from '../core/session/utils.ts'
import { trustHostKey } from '../core/connections/ssh-tunnel.ts'
import { AppError, type ConnectionConfig, type Session } from '../core/types/index.ts'
import { freePort } from '../launcher/common.ts'
import { assertEquals, assertRejects } from './assert.ts'
import { tempDir } from './helpers.ts'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// Only logs in: DuckDB ignores host and port, so no forward is ever opened through the tunnel.
let server: Server
let port: number
const clients = new Set<Connection>()
let logins = 0

beforeAll(async () => {
  server = new Server({ hostKeys: [utils.generateKeyPairSync('ed25519').private] }, (client) => {
    clients.add(client)
    client.on('close', () => clients.delete(client))
    client.on('error', () => {})
    client.on('authentication', (ctx) => {
      if (ctx.method === 'password' && ctx.password === 'secret') return ctx.accept()
      ctx.reject(['password'])
    })
    client.on('ready', () => logins++)
  })
  port = await freePort()
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve))
  // Confirms the unknown host key the way the UI does: with the fingerprint the first connect was refused with.
  const refused = await new Connector(async () => {}).connect(config('trust'), 'trust', false).catch((e) => e)
  assertEquals(refused.key, 'sshHostKeyUnknown')
  assertEquals(trustHostKey('127.0.0.1', port, refused.params.fingerprint), true)
})

afterAll(() => {
  for (const c of clients) c.end()
  server.close()
})

const config = (id: string, extra: Partial<ConnectionConfig> = {}): ConnectionConfig => ({
  id,
  name: id,
  dialect: 'duckdb',
  file: ':memory:',
  ssh: true,
  sshHost: '127.0.0.1',
  sshPort: port,
  sshUser: 'dbm',
  sshAuth: 'password',
  sshSecret: 'secret',
  ...extra,
})

function connector() {
  const hostKeys: [string, string][] = []
  const c = new Connector(async (id, fingerprint) => void hostKeys.push([id, fingerprint]))
  const tunnels = (c as unknown as { tunnels: Map<string, { refs: number }> }).tunnels
  return { c, hostKeys, tunnels }
}

/** Waits until the server has seen the SSH connections end. */
async function connectionsDrop(count: number) {
  for (let i = 0; i < 50 && clients.size > count; i++) await sleep(20)
  assertEquals(clients.size, count)
}

test('sessions without SSH connect directly', async () => {
  const { c, tunnels } = connector()
  const s = await c.connect({ id: 'plain', name: 'plain', dialect: 'duckdb', file: ':memory:' }, 'plain', true)
  assertEquals((await s.execute('select 42', { rowLimit: 1 })).resultSets[0]!.rows, [[42]])
  assertEquals(tunnels.size, 0)
  await s.close()
})

test('sessions of a key share one tunnel, which closes with the last session', async () => {
  const { c, hostKeys, tunnels } = connector()
  const before = logins
  const [a, b] = await Promise.all([c.connect(config('t1'), 't1', true), c.connect(config('t1'), 't1', true)])
  assertEquals(logins - before, 1)
  assertEquals(tunnels.get('t1')!.refs, 2)
  assertEquals(hostKeys.length, 1)
  assertEquals(hostKeys[0]![0], 't1')
  await a.close()
  // Closing twice gives back the share only once.
  await a.close().catch(() => {})
  assertEquals(tunnels.get('t1')!.refs, 1)
  await b.close()
  assertEquals(tunnels.size, 0)
  await connectionsDrop(0)
})

test('different keys get their own tunnels; saveHostKey false records nothing', async () => {
  const { c, hostKeys, tunnels } = connector()
  const before = logins
  const a = await c.connect(config('k1'), 'k1', false)
  const b = await c.connect(config('k2'), 'k2', false)
  assertEquals(logins - before, 2)
  assertEquals([...tunnels.keys()].sort(), ['k1', 'k2'])
  assertEquals(hostKeys.length, 0)
  await Promise.all([a.close(), b.close()])
  assertEquals(tunnels.size, 0)
  await connectionsDrop(0)
})

test('a session opened after the tunnel closed opens a new one', async () => {
  const { c, tunnels } = connector()
  const before = logins
  await (await c.connect(config('re'), 're', true)).close()
  await (await c.connect(config('re'), 're', true)).close()
  assertEquals(logins - before, 2)
  assertEquals(tunnels.size, 0)
  await connectionsDrop(0)
})

test('stream through the SSH wrapper passes the bound values on', async () => {
  let passed: unknown
  const params = { day: { type: 'date', value: '2024-01-02' } } as const
  const session = { stream: async (...args: unknown[]) => void (passed = args[2]) } as unknown as Session
  await releasing(session, () => {}).stream('select ${day}', { columns() {}, rows: async () => {} }, params)
  assertEquals(passed, params)
})

test('a failed login leaves no tunnel behind', async () => {
  const { c, tunnels } = connector()
  const error = await assertRejects(() => c.connect(config('bad', { sshSecret: 'wrong' }), 'bad', true), AppError)
  assertEquals((error as AppError).key, 'sshAuthFailed')
  assertEquals(tunnels.size, 0)
})

test('a driver that cannot connect gives back its share of the tunnel', async () => {
  const { c, tunnels } = connector()
  const file = join(await tempDir(), 'missing', 'db.duckdb')
  const kept = await c.connect(config('drv'), 'drv', true)
  await assertRejects(() => c.connect(config('drv', { file }), 'drv', true))
  assertEquals(tunnels.get('drv')!.refs, 1)
  await kept.close()
  assertEquals(tunnels.size, 0)
  await connectionsDrop(0)
})
