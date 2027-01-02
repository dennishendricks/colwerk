import { test } from 'bun:test'
import { readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tempDir } from './helpers.ts'
import { assertEquals, assertRejects, assertStringIncludes } from './assert.ts'
import { type Keychain, KeychainUnavailable } from '../core/platform/keychain.ts'
import { ConnectionStore, connectsDifferently } from '../core/connections/store.ts'
import type { ConnectionConfig } from '../core/types/index.ts'

class FakeKeychain implements Keychain {
  value?: string
  constructor(private error?: Error) {}
  async get() {
    if (this.error) throw this.error
    return this.value
  }

  async set(secret: string) {
    this.value = secret
  }
}

const conn: ConnectionConfig = { id: 'c1', name: 'c', dialect: 'postgres', password: 'geheim' }
const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  )

async function withDir(fn: (dir: string) => Promise<void>) {
  const dir = await tempDir()
  try {
    await fn(dir)
  } finally {
    await rm(dir, { recursive: true })
  }
}

test('store: a new key goes into the keychain, no key file', () =>
  withDir(async (dir) => {
    const chain = new FakeKeychain()
    await new ConnectionStore(dir, chain).save(conn)
    assertEquals(typeof chain.value, 'string')
    assertEquals(await exists(`${dir}/secret.key`), false)
    assertEquals((await new ConnectionStore(dir, chain).get('c1')).password, 'geheim')
  }))

test('store: only a change beyond name, folder and color connects differently', () => {
  const before: ConnectionConfig = { ...conn, host: 'db', color: 'red', password: undefined }
  assertEquals(connectsDifferently(before, { ...before, name: 'other', folder: 'team', color: 'blue' }), false)
  assertEquals(connectsDifferently(before, { ...before, password: '' }), false)
  assertEquals(connectsDifferently(before, { ...before, host: 'other' }), true)
  assertEquals(connectsDifferently(before, { ...before, password: 'neu' }), true)
})

test('store: an existing key file moves into the keychain', () =>
  withDir(async (dir) => {
    await new ConnectionStore(dir, null).save(conn)
    assertEquals(await exists(`${dir}/secret.key`), true)
    const chain = new FakeKeychain()
    assertEquals((await new ConnectionStore(dir, chain).get('c1')).password, 'geheim')
    assertEquals(await exists(`${dir}/secret.key`), false)
    assertEquals((await new ConnectionStore(dir, chain).get('c1')).password, 'geheim')
  }))

test('store: without keychain the key file is used; other keychain errors surface', () =>
  withDir(async (dir) => {
    await new ConnectionStore(dir, new FakeKeychain(new KeychainUnavailable('no secret service'))).save(conn)
    assertEquals(await exists(`${dir}/secret.key`), true)
    assertEquals((await new ConnectionStore(dir, null).get('c1')).password, 'geheim')
    await assertRejects(
      () => new ConnectionStore(dir, new FakeKeychain(new Error('access denied'))).get('c1'),
      Error,
      'access denied',
    )
  }))

test('store: an empty password removes the stored one, undefined keeps it', () =>
  withDir(async (dir) => {
    const store = new ConnectionStore(dir, new FakeKeychain())
    await store.save(conn)
    await store.save({ ...conn, password: undefined })
    assertEquals((await store.list())[0]!.hasPassword, true)
    await store.save({ ...conn, password: '' })
    assertEquals((await store.list())[0]!.hasPassword, false)
  }))

test('store: an unknown id is a 404', () =>
  withDir(async (dir) => {
    const err = await assertRejects(() => new ConnectionStore(dir, null).get('missing'), Error, 'Unknown connection')
    assertEquals((err as unknown as { statusCode: number }).statusCode, 404)
  }))

test('store: the SSH secret is encrypted like the password, and the host key is recorded once', () =>
  withDir(async (dir) => {
    const store = new ConnectionStore(dir, new FakeKeychain())
    await store.save({ ...conn, ssh: true, sshSecret: 'tunnel-geheim' })
    assertEquals((await readFile(join(dir, 'connections.json'), 'utf8')).includes('tunnel-geheim'), false)
    const [summary] = await store.list()
    assertEquals([summary!.hasSshSecret, 'sshSecret' in summary!], [true, false])
    assertEquals((await store.get('c1')).sshSecret, 'tunnel-geheim')
    await store.save({ ...conn, ssh: true, sshSecret: undefined })
    assertEquals((await store.get('c1')).sshSecret, 'tunnel-geheim')
    await store.setSshHostKey('c1', 'SHA256:first')
    await store.setSshHostKey('c1', 'SHA256:second')
    assertEquals((await store.get('c1')).sshHostKey, 'SHA256:first')
    await store.save({ ...conn, ssh: true, sshSecret: '' })
    assertEquals((await store.list())[0]!.hasSshSecret, false)
  }))

test('store: the MCP password is encrypted like the password and never listed', () =>
  withDir(async (dir) => {
    const store = new ConnectionStore(dir, new FakeKeychain())
    await store.save({ ...conn, mcpLogin: true, mcpUser: 'reader', mcpPassword: 'mcp-geheim' })
    const file = await readFile(join(dir, 'connections.json'), 'utf8')
    assertEquals(file.includes('mcp-geheim'), false)
    assertEquals(file.includes('"mcpPasswordEnc": "v1:'), true)
    const [summary] = await store.list()
    assertEquals(
      [summary!.hasMcpPassword, 'mcpPassword' in summary!, 'mcpPasswordEnc' in summary!],
      [true, false, false],
    )
    assertEquals((await store.get('c1')).mcpPassword, 'mcp-geheim')
    await store.save({ ...conn, mcpLogin: true, mcpPassword: undefined })
    assertEquals((await store.get('c1')).mcpPassword, 'mcp-geheim')
    await store.save({ ...conn, mcpLogin: true, mcpPassword: '' })
    assertEquals((await store.list())[0]!.hasMcpPassword, false)
  }))

test('store: a damaged connections.json is an error with its path and is never overwritten', () =>
  withDir(async (dir) => {
    await writeFile(join(dir, 'connections.json'), '[{')
    const store = new ConnectionStore(dir, null)
    await assertRejects(() => store.list(), Error, join(dir, 'connections.json'))
    await assertRejects(() => store.save(conn), Error, 'is damaged')
    assertEquals(await readFile(join(dir, 'connections.json'), 'utf8'), '[{')
  }))

test('store: color and write confirmation reach the summary', () =>
  withDir(async (dir) => {
    const store = new ConnectionStore(dir, new FakeKeychain())
    await store.save({ ...conn, color: 'red', confirmWrites: true })
    const [summary] = await store.list()
    assertEquals([summary!.color, summary!.confirmWrites], ['red', true])
  }))

test('store: a secret reference is plain config and replaces the stored password', () =>
  withDir(async (dir) => {
    const store = new ConnectionStore(dir, new FakeKeychain())
    const passwordRef = { provider: '1password', reference: 'op://v/i/p' } as const
    await store.save({ ...conn, password: '', passwordRef })
    const file = await readFile(`${dir}/connections.json`, 'utf8')
    assertStringIncludes(file, 'op://v/i/p')
    assertEquals(file.includes('passwordEnc'), false)
    const [saved] = await store.list()
    assertEquals([saved!.passwordRef, saved!.hasPassword], [passwordRef, false])
  }))

test('store: concurrent first uses create one key', () =>
  withDir(async (dir) => {
    const chain = new FakeKeychain()
    let sets = 0
    const set = chain.set.bind(chain)
    chain.set = async (secret) => {
      sets++
      await new Promise((r) => setTimeout(r, 5))
      await set(secret)
    }
    const store = new ConnectionStore(dir, chain)
    await Promise.all([store.maskKey(), store.save(conn)])
    assertEquals(sets, 1)
    assertEquals((await new ConnectionStore(dir, chain).get('c1')).password, 'geheim')
  }))

test('store: saving a connection without variables keeps the stored ones', () =>
  withDir(async (dir) => {
    const store = new ConnectionStore(dir, new FakeKeychain())
    const variables = { tenant: { value: '42', type: 'number' as const } }
    await store.save({ ...conn, variables })
    // As the connection dialog saves: its body has no variables.
    await store.save({ ...conn, name: 'renamed' })
    const saved = await store.get('c1')
    assertEquals(saved.name, 'renamed')
    assertEquals(saved.variables, variables)
  }))

test('store: no second key is created while secrets are encrypted with the first', () =>
  withDir(async (dir) => {
    const chain = new FakeKeychain()
    await new ConnectionStore(dir, chain).save(conn)
    const before = await readFile(`${dir}/connections.json`, 'utf8')
    // The keychain is not available for one start, or it has lost the key: no key file stands in for it.
    for (const broken of [new FakeKeychain(new KeychainUnavailable('no secret service')), new FakeKeychain(), null]) {
      const store = new ConnectionStore(dir, broken)
      await assertRejects(() => store.get('c1'), Error, 'key of the stored passwords')
      await assertRejects(() => store.save({ ...conn, id: 'c2' }), Error, 'key of the stored passwords')
      await assertRejects(() => store.maskKey(), Error, 'key of the stored passwords')
      assertEquals(await exists(`${dir}/secret.key`), false)
      assertEquals(broken?.value, undefined)
    }
    assertEquals(await readFile(`${dir}/connections.json`, 'utf8'), before)
    // The key is back: the same store reads the password again.
    assertEquals((await new ConnectionStore(dir, chain).get('c1')).password, 'geheim')
  }))

test('store: without encrypted secrets a new key is created, also after they were removed', () =>
  withDir(async (dir) => {
    const store = new ConnectionStore(dir, null)
    await store.save({ ...conn, password: undefined })
    await store.save({ ...conn, id: 'c2' })
    await rm(`${dir}/secret.key`)
    const restarted = new ConnectionStore(dir, null)
    await restarted.remove('c2')
    await restarted.save({ ...conn, id: 'c3' })
    assertEquals((await restarted.get('c3')).password, 'geheim')
  }))
