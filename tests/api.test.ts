// End-to-end tests of the Nitro layer against the production build (`.output`, created by
// `bun run compile` / `bun run desktop` or `bun --bun nuxt build`). Skipped without a build.
import { afterAll, beforeAll, describe, test } from 'bun:test'
import { readdirSync } from 'node:fs'
import { readFile, rm, stat, writeFile } from 'node:fs/promises'
import { assert, assertEquals, assertStringIncludes } from './assert.ts'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { drivers } from '../core/engine/registry.ts'
import { API_BODY_BYTES, CELL_CHARS } from '../core/session/result-limits.ts'
import { freePort } from '../launcher/common.ts'
import { reachable, tempDir, testConnections } from './helpers.ts'

const built = await stat('.output/server/index.mjs').then(
  () => true,
  () => false,
)
const pgUp = await reachable(testConnections.postgres)

async function rawStatus(port: number, host: string, token: string): Promise<number> {
  const { promise, resolve, reject } = Promise.withResolvers<string>()
  const socket = await Bun.connect({
    hostname: '127.0.0.1',
    port,
    socket: { data: (_, data) => resolve(data.toString()), error: (_, e) => reject(e) },
  })
  socket.write(`GET /api/drivers HTTP/1.1\r\nHost: ${host}\r\nx-colwerk-token: ${token}\r\nConnection: close\r\n\r\n`)
  const status = Number((await promise).split(' ')[1])
  socket.end()
  return status
}

describe.skipIf(!built)('api: security and end-to-end flow', () => {
  const token = 'a'.repeat(64)
  const mcpToken = 'c'.repeat(64)
  let port: number
  let base: string
  let dataDir: string
  let server: Bun.Subprocess

  const call = (path: string, init: RequestInit = {}, headers: Record<string, string> = { 'x-colwerk-token': token }) =>
    fetch(base + path, {
      ...init,
      headers: { 'content-type': 'application/json', ...headers, ...(init.headers as Record<string, string>) },
    })
  const json = async (res: Response) => {
    const body = await res.json()
    assert(res.ok, `${res.status} ${JSON.stringify(body)}`)
    return body
  }

  beforeAll(async () => {
    port = await freePort()
    base = `http://127.0.0.1:${port}`
    dataDir = await tempDir()
    // The build only exports the request listener (preset `node-listener`); launcher/main.ts serves it in the app.
    const serve = `import { createServer } from 'node:http'
      const { listener } = await import('${pathToFileURL(resolve('.output/server/index.mjs'))}')
      createServer(listener).listen(${port}, '127.0.0.1')`
    server = Bun.spawn([process.execPath, '-e', serve], {
      // Without keychain: no entries in the developer's keychain, and the key file can be checked.
      env: {
        ...process.env,
        COLWERK_TOKEN: token,
        COLWERK_MCP_TOKEN: mcpToken,
        COLWERK_DATA_DIR: dataDir,
        COLWERK_KEYCHAIN: 'off',
      },
      stdout: 'ignore',
      stderr: 'ignore',
    })
    for (let i = 0; i < 100; i++) {
      if (
        await fetch(base).then(
          (r) => (r.body?.cancel(), true),
          () => false,
        )
      )
        break
      await new Promise((r) => setTimeout(r, 100))
    }
  })

  afterAll(async () => {
    server?.kill()
    await server?.exited
    if (dataDir) await rm(dataDir, { recursive: true })
  })

  test('rejects requests without valid token, foreign host or origin', async () => {
    const statuses = await Promise.all(
      [
        call('/api/drivers', {}, {}),
        call('/api/drivers', {}, { 'x-colwerk-token': 'b'.repeat(64) }),
        call('/api/drivers', {}, { 'x-colwerk-token': token, origin: 'http://evil.example' }),
      ].map((p) => p.then((r) => (r.body?.cancel(), r.status))),
    )
    assertEquals(statuses, [401, 401, 403])
    // fetch() always sends the real Host header, so DNS rebinding is simulated with a raw request.
    assertEquals(await rawStatus(port, `evil.example:${port}`, token), 403)
    assertEquals(await rawStatus(port, `127.0.0.1:${port}`, token), 200)
    const ok = await call('/api/drivers', {}, { 'x-colwerk-token': token, origin: base })
    assertEquals((await json(ok)).length, drivers.length)
  })

  test('refuses request bodies over the limit before reading them', async () => {
    const { promise, resolve, reject } = Promise.withResolvers<string>()
    const socket = await Bun.connect({
      hostname: '127.0.0.1',
      port,
      socket: { data: (_, data) => resolve(data.toString()), error: (_, e) => reject(e) },
    })
    socket.write(
      `POST /api/tabs/x/execute HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nx-colwerk-token: ${token}\r\n` +
        `Content-Type: application/json\r\nContent-Length: ${API_BODY_BYTES + 1}\r\nConnection: close\r\n\r\n`,
    )
    assertEquals(Number((await promise).split(' ')[1]), 413)
    socket.end()
  })

  // Long cells reach the editor cut; the full value comes on demand and goes into an export of the shown rows (#163).
  test('cuts long cells, serves their full value and exports it whole', async () => {
    const post = (path: string, body: object) => call(path, { method: 'POST', body: JSON.stringify(body) })
    const conn = await json(
      await post('/api/connections', { name: 'cut', dialect: 'sqlite', file: `${dataDir}/cut.db` }),
    )
    const full = '0'.repeat(2 * (CELL_CHARS + 10))
    const result = await json(
      await post('/api/tabs/cut/execute', {
        connectionId: conn.id,
        sql: `select hex(zeroblob(${CELL_CHARS + 10})) as v`,
      }),
    )
    const set = result.resultSets[0]
    assertEquals(set.rows[0][0].length, CELL_CHARS)
    assertEquals(set.cut[0].length, full.length)
    assertEquals((await json(await call(`/api/tabs/cut/cell?key=${set.cut[0].key}`))).value, full)
    assertEquals((await call(`/api/tabs/other/cell?key=${set.cut[0].key}`)).status, 400)
    await json(
      await post('/api/tabs/cut/export', {
        format: 'csv',
        path: `${dataDir}/cut.csv`,
        columns: set.columns,
        rows: set.rows,
        cut: set.cut,
      }),
    )
    assertStringIncludes(await readFile(`${dataDir}/cut.csv`, 'utf8'), full)
    await json(await call('/api/tabs/cut', { method: 'DELETE' }))
    await json(await call(`/api/connections/${conn.id}`, { method: 'DELETE' }))
  })

  test('serves the SPA shell without token', async () => {
    const res = await fetch(base)
    assertEquals(res.status, 200)
    assertStringIncludes(await res.text(), 'id="__nuxt"')
  })

  test('saves and restores the open tabs', async () => {
    assertEquals(await json(await call('/api/workspace')), { windows: {} })
    const main = {
      tabs: [{ id: 't1', title: 'Abfrage 1', sql: 'select 1', rowLimit: 200, timeout: 60 }],
      activeTabId: 't1',
    }
    const moved = {
      tabs: [{ id: 't2', title: 'Abfrage 2', sql: 'select 2', rowLimit: 200, timeout: 60 }],
      activeTabId: 't2',
    }
    const save = (window: string, workspace: object) =>
      call('/api/workspace', { method: 'POST', body: JSON.stringify({ window, ...workspace }) }).then(json)
    await Promise.all([save('main', main), save('window-2', moved)])
    assertEquals(await json(await call('/api/workspace')), { windows: { main, 'window-2': moved } })
    // A window without tabs is removed.
    await save('window-2', { tabs: [] })
    assertEquals(await json(await call('/api/workspace')), { windows: { main } })
    const bad = await call('/api/workspace', { method: 'POST', body: JSON.stringify({ tabs: [] }) })
    assertEquals((bad.body?.cancel(), bad.status), 400)
    const tooMany = await call('/api/workspace', {
      method: 'POST',
      body: JSON.stringify({ window: 'main', tabs: Array.from({ length: 1001 }, () => ({})) }),
    })
    assertEquals((tooMany.body?.cancel(), tooMany.status), 400)
    for (let i = 0; i < 99; i++) await save(`w${i}`, moved)
    const extra = await call('/api/workspace', { method: 'POST', body: JSON.stringify({ window: 'w99', ...moved }) })
    assertEquals((extra.body?.cancel(), extra.status), 400)
    // A window already saved can still be updated.
    assertEquals(await save('w0', main), { ok: true })
    for (let i = 0; i < 99; i++) await save(`w${i}`, { tabs: [] })
  })

  test('rejects introspection requests with names that are no strings', async () => {
    const statuses = await Promise.all(
      [
        { kind: 'tables', schema: 1 },
        { kind: 'columns', schema: 's', table: ['t'] },
        { kind: 'ddl', object: 'view', schema: 's', name: { x: 1 } },
      ].map((request) =>
        call('/api/connections/x/introspect', { method: 'POST', body: JSON.stringify({ request }) }).then(
          (r) => (r.body?.cancel(), r.status),
        ),
      ),
    )
    assertEquals(statuses, [400, 400, 400])
  })

  test('writes and reads query files', async () => {
    const path = `${dataDir}/query.sql`
    await json(await call('/api/files/write', { method: 'POST', body: JSON.stringify({ path, sql: 'select 1;\n' }) }))
    assertEquals(await json(await call('/api/files/read', { method: 'POST', body: JSON.stringify({ path }) })), {
      sql: 'select 1;\n',
    })
    const statuses = await Promise.all(
      [
        call('/api/files/read', { method: 'POST', body: JSON.stringify({ path: 'query.sql' }) }),
        call('/api/files/read', { method: 'POST', body: JSON.stringify({ path: `${dataDir}/missing.sql` }) }),
        call('/api/files/write', { method: 'POST', body: JSON.stringify({ path }) }),
      ].map((p) => p.then((r) => (r.body?.cancel(), r.status))),
    )
    assertEquals(statuses, [400, 400, 400])
    // Files above 20 MB are refused with a text for the UI.
    const large = `${dataDir}/large.sql`
    await writeFile(large, new Uint8Array(20 * 1024 * 1024 + 1))
    const refused = await call('/api/files/read', { method: 'POST', body: JSON.stringify({ path: large }) })
    assertEquals([refused.status, (await refused.json()).data?.key], [400, 'fileTooLarge'])
  })

  test('stores secret references instead of passwords', async () => {
    const passwordRef = { provider: 'keepassxc', database: '/tmp/x.kdbx', entry: 'db' }
    const conn = { name: 'ref', dialect: 'postgres', host: 'localhost', passwordRef, password: 'ignored' }
    const { id } = await json(await call('/api/connections', { method: 'POST', body: JSON.stringify(conn) }))
    const listed = (await json(await call('/api/connections'))).find((c: { id: string }) => c.id === id)
    assertEquals([listed.passwordRef, listed.hasPassword], [passwordRef, false])
    await json(await call(`/api/connections/${id}`, { method: 'DELETE' }))

    const invalid = { ...conn, passwordRef: { provider: 'bitwarden', item: '' } }
    const bad = await call('/api/connections', { method: 'POST', body: JSON.stringify(invalid) })
    assertEquals([bad.status, (await bad.json()).data?.key], [400, 'invalidSecretRef'])
    const unlock = await call('/api/vaults/unlock', {
      method: 'POST',
      body: JSON.stringify({ provider: 'nope', secret: 'x' }),
    })
    assertEquals((unlock.body?.cancel(), unlock.status), 400)
  })

  test('imports connections from a chosen file without sending secrets to the UI', async () => {
    const path = `${dataDir}/pgpass`
    await writeFile(path, 'import.example.com:5432:app:alice:pgpass-secret\nimport.example.com:5432:app:alice:again\n')
    const post = (url: string, body: object) => call(url, { method: 'POST', body: JSON.stringify(body) })
    const sources = await json(await call('/api/connections/import'))
    assertEquals(sources.map((s: { source: string }) => s.source).sort(), [
      'ads',
      'beekeeper',
      'colwerk',
      'dbeaver',
      'dbt',
      'pgpass',
    ])
    assertEquals((await post('/api/connections/import/scan', { source: 'pgpass', path: 'relative' })).status, 400)
    const missing = await post('/api/connections/import/scan', { source: 'pgpass', path: `${dataDir}/nope` })
    assertEquals((await missing.json()).data.key, 'importNotFound')
    const preview = await json(await post('/api/connections/import/scan', { source: 'pgpass', path }))
    assertEquals(
      preview.items.map((i: { duplicate?: string }) => i.duplicate),
      [undefined, 'alice@import.example.com:5432/app'],
    )
    assertEquals(JSON.stringify(preview).includes('pgpass-secret'), false)
    const keys = preview.items.map((i: { key: string }) => i.key)
    const result = await json(await post('/api/connections/import', { source: 'pgpass', path, keys }))
    assertEquals(result, { imported: 1, failed: [] })
    const listed = await json(await call('/api/connections'))
    const imported = listed.find((c: { name: string }) => c.name === 'alice@import.example.com:5432/app')
    assertEquals([imported.hasPassword, imported.password], [true, undefined])
    // Importing again finds it as a duplicate.
    assertEquals(await json(await post('/api/connections/import', { source: 'pgpass', path, keys })), {
      imported: 0,
      failed: [],
    })
    // The other tests expect a store without it.
    await json(await call(`/api/connections/${imported.id}`, { method: 'DELETE' }))
  })

  test('moves connections with their passwords through a settings file sealed with a passphrase', async () => {
    const post = (url: string, body: object) => call(url, { method: 'POST', body: JSON.stringify(body) })
    const saved = await json(
      await post('/api/connections', {
        name: 'Moved',
        dialect: 'postgres',
        host: 'move.example.com',
        user: 'bob',
        password: 'move-secret',
      }),
    )
    const path = `${dataDir}/colwerk-settings.json`
    const parts = ['connections', 'settings', 'history', 'snippets']
    assertEquals(await json(await post('/api/settings-file/export', { path, parts, passphrase: 'pass' })), {
      connections: (await json(await call('/api/connections'))).length,
      secrets: true,
    })
    assertEquals((await readFile(path, 'utf8')).includes('move-secret'), false)
    await json(await call(`/api/connections/${saved.id}`, { method: 'DELETE' }))

    const preview = await json(await post('/api/settings-file/preview', { path }))
    const moved = preview.connections.find((c: { connection: { id: string } }) => c.connection.id === saved.id)
    assertEquals([moved.status, preview.hasSecrets], ['new', true])
    const body = { path, parts, add: [saved.id], passphrase: 'wrong' }
    assertEquals((await (await post('/api/settings-file/import', body)).json()).data.key, 'passphraseWrong')
    assertEquals(await json(await post('/api/settings-file/import', { ...body, passphrase: 'pass' })), {
      connections: 1,
      failed: [],
    })
    const listed = (await json(await call('/api/connections'))).find((c: { id: string }) => c.id === saved.id)
    assertEquals([listed.name, listed.hasPassword], ['Moved', true])
    await json(await call(`/api/connections/${saved.id}`, { method: 'DELETE' }))
  })

  test('trusts only an SSH host key a connect was refused with', async () => {
    const body = { host: 'ssh.example.com', port: 22, fingerprint: 'SHA256:chosen-by-the-caller' }
    assertEquals((await call('/api/ssh/trust', { method: 'POST', body: JSON.stringify(body) })).status, 409)
  })

  test('imports references to password managers only when confirmed one by one', async () => {
    const path = `${dataDir}/colwerk-connections.json`
    const passwordRef = { provider: 'bitwarden', item: 'bank' }
    const sshSecretRef = { provider: 'bitwarden', item: 'bastion' }
    const connection = {
      dialect: 'postgres',
      host: 'ref.example.com',
      passwordRef,
      ssh: true,
      sshHost: 'b',
      sshUser: 'u',
    }
    const connections = [
      { ...connection, name: 'confirmed', sshAuth: 'password', sshSecretRef },
      { ...connection, name: 'unconfirmed', database: 'other', sshAuth: 'password', sshSecretRef },
    ]
    await writeFile(path, JSON.stringify({ format: 'colwerk-connections', version: 1, connections }))
    const post = (url: string, body: object) => call(url, { method: 'POST', body: JSON.stringify(body) })
    const body = {
      source: 'colwerk',
      path,
      keys: ['connection-1', 'connection-2'],
      refs: ['connection-1:passwordRef', 'connection-1:sshSecretRef'],
    }
    assertEquals(await json(await post('/api/connections/import', body)), { imported: 2, failed: [] })
    const listed = await json(await call('/api/connections'))
    const find = (name: string) => listed.find((c: { name: string }) => c.name === name)
    assertEquals([find('confirmed').passwordRef, find('confirmed').sshSecretRef], [passwordRef, sshSecretRef])
    assertEquals([find('unconfirmed').passwordRef, find('unconfirmed').sshSecretRef], [undefined, undefined])
    for (const name of ['confirmed', 'unconfirmed']) {
      await json(await call(`/api/connections/${find(name).id}`, { method: 'DELETE' }))
    }
  })

  test('imports a file into a new table and reports unknown imports and invalid targets', async () => {
    const post = (path: string, body: object) => call(path, { method: 'POST', body: JSON.stringify(body) })
    const csv = `${dataDir}/import.csv`
    await writeFile(csv, 'id,name\n1,a\n2,b\n')
    const target = await json(
      await post('/api/connections', { name: 'import target', dialect: 'sqlite', file: `${dataDir}/import.db` }),
    )
    const source = { kind: 'file', path: csv }
    const preview = await json(await post('/api/imports/preview', { source }))
    assertEquals(
      preview.columns.map((c: { name: string }) => c.name),
      ['id', 'name'],
    )
    const start = await json(
      await post('/api/imports/job1/start', {
        source,
        target: {
          connectionId: target.id,
          schema: 'main',
          table: 'imported',
          create: 'create table "main"."imported" ("id" integer, "name" text)',
        },
        columns: [
          { source: 0, name: 'id', type: 'integer' },
          { source: 1, name: 'name', type: 'text' },
        ],
        strategy: 'append',
        keys: [],
        batchSize: 1,
        onError: 'stop',
      }),
    )
    assertEquals([start.inserted, start.error], [2, undefined])
    const statuses = await Promise.all(
      [
        call('/api/imports/job1'),
        post('/api/imports/preview', { source: { kind: 'file', path: 'relative.csv' } }),
        post('/api/imports/job2/start', { source: { kind: 'table', connectionId: 'x', schema: 's', table: 't' } }),
      ].map((p) => p.then((r) => (r.body?.cancel(), r.status))),
    )
    assertEquals(statuses, [404, 400, 400])
    assertEquals((await json(await post('/api/imports/job1/cancel', {}))).ok, true)
    await json(await call(`/api/connections/${target.id}`, { method: 'DELETE' }))
  })

  test('masks PII in exports and MCP answers', async () => {
    const post = (path: string, body: object) => call(path, { method: 'POST', body: JSON.stringify(body) })
    const conn = await json(
      await post('/api/connections', { name: 'pii', dialect: 'sqlite', file: `${dataDir}/pii.db` }),
    )
    await json(
      await post('/api/tabs/pii/execute', {
        connectionId: conn.id,
        sql: 'create table customers (id integer, email text, note text)',
      }),
    )
    await json(
      await post('/api/tabs/pii/execute', {
        connectionId: conn.id,
        sql: "insert into customers values (1, 'jane.doe@example.com', 'vip')",
      }),
    )
    const exported = await json(
      await post('/api/tabs/pii/export', {
        format: 'csv',
        path: `${dataDir}/pii.csv`,
        connectionId: conn.id,
        sql: 'select * from customers',
        mask: true,
      }),
    )
    assertEquals(exported.masked, ['email'])
    const csv = await readFile(`${dataDir}/pii.csv`, 'utf8')
    assertStringIncludes(csv, 'j***@example.com')
    assert(!csv.includes('jane.doe'))

    let id = 0
    const tool = async (name: string, args: object) => {
      const res = await call(
        '/mcp',
        {
          method: 'POST',
          body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } }),
        },
        { accept: 'application/json, text/event-stream', authorization: `Bearer ${mcpToken}` },
      )
      const { result } = await res.json()
      return { error: result.isError === true, text: result.content[0].text as string }
    }
    const sample = JSON.parse(
      (await tool('sample-rows', { connectionId: conn.id, schema: 'main', table: 'customers' })).text,
    )
    assertEquals(sample.rows, [{ id: 1, email: 'j***@example.com', note: 'vip' }])
    const refused = await tool('run-query', { connectionId: conn.id, sql: 'select email as x from customers' })
    assertEquals(refused.error, true)
    assertStringIncludes(refused.text, 'masked columns')
    assertEquals(
      JSON.parse((await tool('run-query', { connectionId: conn.id, sql: 'select id from customers' })).text).rows,
      [[1]],
    )
    // Long cells are cut, and the answer stops at its size limit.
    const sql = `with recursive r(n) as (select 1 union all select n + 1 from r where n < 20)
      select replace(hex(zeroblob(150000)), '0', 'x') as v from r`
    const large = JSON.parse((await tool('run-query', { connectionId: conn.id, sql })).text)
    assert(large.rows.length < 20 && large.truncated)
    assertStringIncludes(large.rows[0][0], '[cut, 300000 characters in all]')
    assertStringIncludes(large.note, 'size limit')
    const described = JSON.parse(
      (await tool('describe-table', { connectionId: conn.id, schema: 'main', tables: ['customers'] })).text,
    )
    assertEquals(
      described.tables[0].columns.map((c: { name: string; masked?: boolean }) => [c.name, !!c.masked]),
      [
        ['id', false],
        ['email', true],
        ['note', false],
      ],
    )
    // Column statistics leave out the values of masked columns; SQLite keeps none, so they come from a sample.
    const stats = JSON.parse(
      (await tool('column-stats', { connectionId: conn.id, schema: 'main', table: 'customers' })).text,
    )
    assertEquals(stats.sampleRows, 1)
    assertEquals(stats.columns[1], {
      name: 'email',
      type: 'TEXT',
      source: 'sample',
      nullFraction: 0,
      distinct: 1,
      masked: true,
    })
    assertEquals(stats.columns[2].top, [{ value: 'vip', fraction: 1 }])
    const routeStats = await json(
      await post(`/api/connections/${conn.id}/stats`, { schema: 'main', table: 'customers' }),
    )
    assertEquals(routeStats.columns[1].min, 'jane.doe@example.com')
    // The other tools mark or refuse masked columns too, and work without a plan check or foreign keys.
    const found = JSON.parse((await tool('search-schema', { connectionId: conn.id, text: 'mail' })).text)
    assertEquals(found.tables[0].columns, [{ name: 'email', type: 'TEXT', comment: null, masked: true }])
    const explained = await tool('explain-query', { connectionId: conn.id, sql: 'select email from customers' })
    assertStringIncludes(explained.text, 'masked columns')
    assertEquals(
      JSON.parse((await tool('explain-query', { connectionId: conn.id, sql: 'select id from customers' })).text).format,
      'text',
    )
    assertEquals(
      JSON.parse((await tool('check-query', { connectionId: conn.id, sql: 'select id from customers' })).text)
        .supported,
      false,
    )
    const ddl = { connectionId: conn.id, schema: 'main', name: 'customers', object: 'table' }
    assertStringIncludes(JSON.parse((await tool('get-ddl', ddl)).text).ddl.toLowerCase(), 'create table')
    assertEquals(
      JSON.parse((await tool('list-relations', { connectionId: conn.id, schema: 'main' })).text).relations,
      [],
    )
    const otherDb = await tool('list-tables', { connectionId: conn.id, schema: 'main', database: 'other' })
    assertEquals(otherDb.error, true)

    // The grid's column menu changes the connection's lists without closing its sessions.
    await json(await post(`/api/connections/${conn.id}/masking`, { maskColumns: ['note'], unmaskColumns: [] }))
    const again = JSON.parse(
      (await tool('sample-rows', { connectionId: conn.id, schema: 'main', table: 'customers' })).text,
    )
    assertEquals(again.rows, [{ id: 1, email: 'j***@example.com', note: '***' }])
    await json(await post('/api/connections', { ...conn, maskMcp: false }))
    const unmasked = JSON.parse(
      (await tool('run-query', { connectionId: conn.id, sql: 'select email from customers' })).text,
    )
    assertEquals(unmasked.rows, [['jane.doe@example.com']])
    await json(await call(`/api/connections/${conn.id}`, { method: 'DELETE' }))
  })

  test('compares tables of two connections and checks the engines', async () => {
    const post = (path: string, body: object) => call(path, { method: 'POST', body: JSON.stringify(body) })
    const connect = async (name: string, dialect: string) =>
      (await json(await post('/api/connections', { name, dialect, file: ':memory:' }))).id as string
    const [a, b, sqlite] = [await connect('A', 'duckdb'), await connect('B', 'duckdb'), await connect('C', 'sqlite')]
    const exec = async (id: string, sql: string) =>
      json(await post(`/api/tabs/compare-${id}/execute`, { connectionId: id, sql, rowLimit: 10 }))
    await exec(
      a,
      `create table t (id integer primary key, name varchar); insert into t values (1, 'x'), (2, 'y'), (3, 'z')`,
    )
    await exec(
      b,
      `create table t (id integer primary key, name varchar); insert into t values (2, 'y'), (3, 'q'), (4, 'w')`,
    )
    const ref = (connectionId: string) => ({ connectionId, schema: 'main', table: 't' })
    const result = await json(await post('/api/compare/data', { id: 'api-compare', source: ref(a), target: ref(b) }))
    assertEquals(result.counts, { same: 1, onlyInSource: 1, onlyInTarget: 1, different: 1 })
    assertStringIncludes(result.script, `insert into "main"."t" ("id", "name") values (1, 'x');`)
    // Neither the same engine nor an engine with schema compare.
    const mixed = await post('/api/compare/data', { id: 'api-compare', source: ref(a), target: ref(sqlite) })
    assertEquals([mixed.status, (await mixed.json()).data.key], [400, 'compareDialects'])
    const schema = await post('/api/compare/schema', { source: ref(a), target: ref(b) })
    assertEquals([schema.status, (await schema.json()).data.key], [400, 'compareUnsupported'])
    const relative = await post('/api/compare/data', {
      id: 'api-compare',
      source: ref(a),
      target: ref(b),
      path: 'x.sql',
    })
    assertEquals((relative.body?.cancel(), relative.status), 400)
    assertEquals(await json(await post('/api/compare/api-compare/cancel', {})), { ok: true })
    for (const id of [a, b, sqlite]) await json(await call(`/api/connections/${id}`, { method: 'DELETE' }))
    await json(await call('/api/history', { method: 'DELETE' }))
  })

  test('mcp: handshake, notifications, templates and errors of the protocol', async () => {
    const headers = { accept: 'application/json, text/event-stream', authorization: `Bearer ${mcpToken}` }
    const rpc = (body: object) => call('/mcp', { method: 'POST', body: JSON.stringify(body) }, headers)
    const init = await json(
      await rpc({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } },
      }),
    )
    assertEquals([init.id, init.result.protocolVersion, init.result.serverInfo.name], [1, '2025-06-18', 'colwerk'])
    assertStringIncludes(init.result.instructions, 'list-connections')
    const notified = await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' })
    assertEquals([notified.status, await notified.text()], [202, ''])
    const { resourceTemplates } = (await json(await rpc({ jsonrpc: '2.0', id: 2, method: 'resources/templates/list' })))
      .result
    assertEquals(resourceTemplates[0].uriTemplate, 'colwerk://connections/{connectionId}/schemas/{schema}')
    const { prompts } = (await json(await rpc({ jsonrpc: '2.0', id: 3, method: 'prompts/list' }))).result
    const question = prompts.find((p: { name: string }) => p.name === 'answer-question')
    assertEquals(question.arguments[0], {
      name: 'connection',
      description: 'Name of the connection in Colwerk',
      required: true,
    })
    assertEquals((await json(await rpc({ jsonrpc: '2.0', id: 4, method: 'nope' }))).error.code, -32601)
    const invalid = (
      await json(
        await rpc({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'run-query', arguments: {} } }),
      )
    ).result
    assertEquals(invalid.isError, true)
    assertStringIncludes(invalid.content[0].text, 'connectionId')
    const tooLarge = await rpc({ jsonrpc: '2.0', id: 6, method: 'ping', params: { pad: 'x'.repeat(1_100_000) } })
    assertEquals((await tooLarge.text(), tooLarge.status), 413)
    const get = await call('/mcp', {}, headers)
    assertEquals((get.body?.cancel(), get.status), 405)
  })

  describe.skipIf(!pgUp)('postgres', () => {
    const pg = testConnections.postgres
    let saved: { id: string; hasPassword: boolean }

    beforeAll(async () => {
      saved = await json(
        await call('/api/connections', {
          method: 'POST',
          body: JSON.stringify({ ...pg, id: undefined, name: 'Local PG' }),
        }),
      )
    })

    test('connection test reports driver errors', async () => {
      const bad = await call('/api/connections/test', {
        method: 'POST',
        body: JSON.stringify({ ...pg, password: 'wrong' }),
      })
      assertEquals(bad.status, 400)
      assertStringIncludes((await bad.json()).message, 'password authentication failed')
      await json(await call('/api/connections/test', { method: 'POST', body: JSON.stringify(pg) }))
    })

    test('rejects logins the driver does not offer and incomplete service principals', async () => {
      const windows = await call('/api/connections/test', {
        method: 'POST',
        body: JSON.stringify({ ...pg, auth: 'windows' }),
      })
      assertEquals(windows.status, 400)
      const sp = await call('/api/connections/test', {
        method: 'POST',
        body: JSON.stringify({ ...pg, auth: 'entra-service-principal', tenantId: 't' }),
      })
      assertEquals(sp.status, 400)
      assertEquals((await sp.json()).data.key, 'servicePrincipalRequired')
    })

    test('stores the password encrypted and never returns it', async () => {
      assertEquals(saved.hasPassword, true)
      assertEquals('password' in saved, false)
      const file = await readFile(`${dataDir}/connections.json`, 'utf8')
      assertEquals(file.includes('"password":'), false)
      assertStringIncludes(file, '"passwordEnc": "v1:')
      if (process.platform !== 'win32') {
        assertEquals((await stat(`${dataDir}/secret.key`)).mode! & 0o777, 0o600)
        assertEquals((await stat(`${dataDir}/connections.json`)).mode! & 0o777, 0o600)
      }
      // Saving without password keeps the stored one.
      await json(
        await call('/api/connections', {
          method: 'POST',
          body: JSON.stringify({ ...pg, id: saved.id, name: 'Renamed', password: undefined }),
        }),
      )
      await json(
        await call('/api/connections/test', {
          method: 'POST',
          body: JSON.stringify({ ...pg, id: saved.id, password: undefined }),
        }),
      )
    })

    test('introspection', async () => {
      const cols = await json(
        await call(`/api/connections/${saved.id}/introspect`, {
          method: 'POST',
          body: JSON.stringify({ request: { kind: 'columns', schema: 'sales', table: 'orders' } }),
        }),
      )
      assertEquals(cols.find((c: { name: string }) => c.name === 'customer_id').references.table, 'customers')
    })

    test('execute keeps a session per tab and honours the row limit', async () => {
      const exec = (tab: string, sql: string, rowLimit = 10) =>
        call(`/api/tabs/${tab}/execute`, {
          method: 'POST',
          body: JSON.stringify({ connectionId: saved.id, sql, rowLimit }),
        })
      const r = (await json(await exec('t1', 'select * from sales.orders', 50))).resultSets[0]
      assertEquals(r.rows.length, 50)
      assertEquals(r.truncated, true)
      await json(await exec('t1', 'create temp table x as select 1 as a'))
      assertEquals((await json(await exec('t1', 'select a from x'))).resultSets[0].rows, [[1]])
      // Another tab has its own session and does not see the temp table. The error carries the transaction state.
      assertEquals((await json(await exec('t2', 'begin'))).transaction, 'open')
      const other = await exec('t2', 'select a from x')
      assertEquals(other.status, 400)
      assertEquals((await other.json()).data.transaction, 'failed')
      assertEquals((await json(await exec('t2', 'rollback'))).transaction, 'idle')
    })

    test('history records executes, newest first, including failed ones', async () => {
      const history = await json(await call('/api/history'))
      // The failed run in t2 is kept next to the identical query from t1: `begin` ran in between.
      assertEquals(
        history.map((e: { sql: string }) => e.sql),
        [
          'rollback',
          'select a from x',
          'begin',
          'select a from x',
          'create temp table x as select 1 as a',
          'select * from sales.orders',
        ],
      )
      assertStringIncludes(history[1].error, 'x')
      assertEquals(history[5].rowCount, 50)
      await json(await call('/api/history', { method: 'DELETE' }))
      assertEquals(await json(await call('/api/history')), [])
    })

    test('export writes the full result or the shown rows to the given path', async () => {
      const dir = await tempDir()
      const exportTo = (name: string, body: object) =>
        call('/api/tabs/t1/export', { method: 'POST', body: JSON.stringify({ path: `${dir}/${name}`, ...body }) })
      // Full result in the tab's session (sees its temp table), without row limit.
      await json(
        await exportTo('full.csv', {
          format: 'csv',
          connectionId: saved.id,
          sql: 'select o.id, x.a from sales.orders o cross join x',
        }),
      )
      const lines = new TextDecoder('utf-8', { ignoreBOM: true })
        .decode(await readFile(`${dir}/full.csv`))
        .trimEnd()
        .split('\r\n')
      assertEquals(lines.length, 50_001)
      assertEquals(lines[0], '\uFEFF"id";"a"')

      await json(
        await exportTo('shown.parquet', {
          format: 'parquet',
          columns: [{ name: 'n', type: 'integer' }],
          rows: [[1], [2]],
        }),
      )
      const parquet = await readFile(`${dir}/shown.parquet`)
      assertEquals(new TextDecoder().decode(parquet.subarray(0, 4)), 'PAR1')

      // Statement errors are reported, and no file is left behind.
      const bad = await exportTo('bad.csv', { format: 'csv', connectionId: saved.id, sql: 'select * from nope' })
      assertEquals(bad.status, 400)
      assertStringIncludes((await bad.json()).message, 'nope')
      const relative = await call('/api/tabs/t1/export', {
        method: 'POST',
        body: JSON.stringify({ format: 'csv', path: 'x.csv', columns: [], rows: [] }),
      })
      assertEquals(relative.status, 400)
      await relative.body?.cancel()

      // Running the statement again must not repeat side effects: only single read-only statements.
      for (const sql of ['insert into x values (2) returning a', 'select 1; select a from x']) {
        const refused = await exportTo('refused.csv', { format: 'csv', connectionId: saved.id, sql })
        assertEquals(refused.status, 400)
        assertStringIncludes((await refused.json()).message, 'read-only')
      }
      const count = await call('/api/tabs/t1/execute', {
        method: 'POST',
        body: JSON.stringify({ connectionId: saved.id, sql: 'select count(*)::int as n from x' }),
      })
      assertEquals((await json(count)).resultSets[0].rows, [[1]])

      // The cancel button aborts a running export; an existing file at the target stays untouched.
      await writeFile(`${dir}/big.parquet`, 'old')
      const running = exportTo('big.parquet', {
        format: 'parquet',
        connectionId: saved.id,
        sql: 'select a.id from sales.orders a cross join sales.orders b',
      })
      await new Promise((r) => setTimeout(r, 300))
      await json(await call('/api/tabs/t1/cancel', { method: 'POST' }))
      const outcome = await running
      assertEquals(outcome.status, 400)
      assertStringIncludes((await outcome.json()).message, 'cancel')
      assertEquals(await readFile(`${dir}/big.parquet`, 'utf8'), 'old')
      assertEquals(readdirSync(dir).sort(), ['big.parquet', 'full.csv', 'shown.parquet'])
      assertEquals(
        (
          await json(
            await call('/api/tabs/t1/execute', {
              method: 'POST',
              body: JSON.stringify({ connectionId: saved.id, sql: 'select 1 as x' }),
            }),
          )
        ).resultSets[0].rows,
        [[1]],
      )
      await rm(dir, { recursive: true })
    })

    test('mcp: requires the MCP token, reads, refuses writes, opens queries in the editor', async () => {
      let id = 0
      const mcp = async (
        method: string,
        params: object,
        headers: Record<string, string> = {
          authorization: `Bearer ${mcpToken}`,
          'x-colwerk-mcp-client': 'test-client 1.0',
        },
      ) => {
        const res = await call(
          '/mcp',
          {
            method: 'POST',
            body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
          },
          { accept: 'application/json, text/event-stream', ...headers },
        )
        return { status: res.status, body: res.ok ? await res.json() : await res.body?.cancel() }
      }
      const tool = async (name: string, args: object) => {
        const { result } = (await mcp('tools/call', { name, arguments: args })).body
        return {
          error: result.isError === true,
          text: result.content[0].text as string,
          data: result.structuredContent,
        }
      }
      // The MCP token only: neither none nor the UI's session token is enough.
      assertEquals((await mcp('tools/list', {}, {})).status, 401)
      assertEquals(
        (await mcp('tools/list', {}, { 'x-colwerk-token': token, authorization: `Bearer ${token}` })).status,
        401,
      )
      const { tools } = (await mcp('tools/list', {})).body.result
      assertEquals(tools.map((x: { name: string }) => x.name).sort(), [
        'check-query',
        'column-stats',
        'compare-schemas',
        'describe-table',
        'explain-query',
        'get-ddl',
        'list-connections',
        'list-relations',
        'list-routines',
        'list-schemas',
        'list-tables',
        'open-query',
        'run-query',
        'sample-rows',
        'search-schema',
      ])

      const { connections } = JSON.parse((await tool('list-connections', {})).text)
      assertEquals(connections[0].connectionId, saved.id)
      assertEquals(connections[0].status, 'connected')
      const result = JSON.parse(
        (
          await tool('run-query', {
            connectionId: saved.id,
            sql: 'select id from sales.orders order by id',
            limit: 2,
          })
        ).text,
      )
      assertEquals(result.rows, [['1'], ['2']])
      assertEquals(result.truncated, true)
      // Refused by the text check, and by the read-only transaction where the text check cannot tell.
      for (const sql of ['delete from sales.orders', `select nextval('sales.orders_id_seq')`]) {
        assertEquals((await tool('run-query', { connectionId: saved.id, sql })).error, true, sql)
      }

      // Structure: search, several tables at once, relations, DDL, plans; answers carry structuredContent.
      const found = (await tool('search-schema', { connectionId: saved.id, text: 'customer' })).data
      const orders = found.tables.find((t: { table: string }) => t.table === 'orders')
      assertEquals(
        orders.columns.map((c: { name: string }) => c.name),
        ['customer_id'],
      )
      assertEquals(found.tables.find((t: { table: string }) => t.table === 'customers').matched, true)
      const described = (
        await tool('describe-table', { connectionId: saved.id, schema: 'sales', tables: ['orders', 'order_totals'] })
      ).data
      assertEquals(
        described.tables.map((t: { type: string }) => t.type),
        ['table', 'view'],
      )
      const { relations } = (await tool('list-relations', { connectionId: saved.id, schema: 'sales' })).data
      assertEquals([relations[0].table, relations[0].refTable], ['orders', 'customers'])
      const view = { connectionId: saved.id, schema: 'sales', name: 'order_totals', object: 'view' }
      assertStringIncludes((await tool('get-ddl', view)).data.ddl.toLowerCase(), 'sum(')
      const sql = 'select * from sales.orders where total > 10'
      assertStringIncludes((await tool('explain-query', { connectionId: saved.id, sql })).data.plan, 'orders')
      assertEquals(
        (await tool('explain-query', { connectionId: saved.id, sql: 'delete from sales.orders' })).error,
        true,
      )
      assertEquals((await tool('check-query', { connectionId: saved.id, sql })).data.supported, true)
      const unknown = await tool('list-schemas', { connectionId: saved.id, database: 'colwerk_no_such_db' })
      assertEquals(unknown.error, true)
      assertStringIncludes(unknown.text, 'Available:')
      const failed = await tool('run-query', { connectionId: saved.id, sql: 'select nope from sales.orders' })
      assertStringIncludes(failed.text, "dialect 'postgres'")
      // With masking on, database messages are withheld (they may quote values), also in the audit log.
      const castSql = 'select c::text::int from public.customers c'
      assertStringIncludes((await tool('run-query', { connectionId: saved.id, sql: castSql })).text, 'whole rows')
      const leakSql = 'select name::int from public.customers'
      const leaked = await tool('run-query', { connectionId: saved.id, sql: leakSql })
      assertStringIncludes(leaked.text, 'error code 22P02')
      assert(!leaked.text.includes('User '), leaked.text)

      // Prompts and resources.
      const { prompts } = (await mcp('prompts/list', {})).body.result
      assertEquals(prompts.map((x: { name: string }) => x.name).sort(), [
        'answer-question',
        'explain-relations',
        'explore-database',
        'optimize-query',
      ])
      const prompt = (
        await mcp('prompts/get', { name: 'answer-question', arguments: { connection: 'pg', question: 'How many?' } })
      ).body.result
      assertStringIncludes(prompt.messages[0].content.text, 'How many?')
      const read = async (uri: string) => (await mcp('resources/read', { uri })).body.result.contents[0].text as string
      assertStringIncludes(await read('colwerk://connections'), saved.id)
      assertStringIncludes(await read(`colwerk://connections/${saved.id}/schemas/sales`), '## orders')

      assertStringIncludes(
        (await tool('open-query', { connectionId: saved.id, sql: 'select 1' })).text,
        'No Colwerk editor window',
      )
      const events = await call('/api/events')
      const reader = events.body!.pipeThrough(new TextDecoderStream()).getReader()
      assertEquals(
        (await tool('open-query', { connectionId: saved.id, sql: 'select 1', description: 'Why' })).error,
        false,
      )
      await reader.read() // ': connected'
      assertStringIncludes((await reader.read()).value!, '"sql":"-- Why\\nselect 1"')
      await reader.cancel()

      // A browser login is never started for an MCP client.
      const entra = await json(
        await call('/api/connections', {
          method: 'POST',
          body: JSON.stringify({
            name: 'Azure',
            dialect: 'mssql',
            host: 'example.database.windows.net',
            auth: 'entra-interactive',
          }),
        }),
      )
      const denied = await tool('run-query', { connectionId: entra.id, sql: 'select 1' })
      assertEquals(denied.error, true)
      assertStringIncludes(denied.text, 'Microsoft Entra sign-in required')
      await json(await call(`/api/connections/${entra.id}`, { method: 'DELETE' }))

      // Every call is logged with the client name, also the refused ones; never with result rows.
      const audit = await json(await call('/api/mcp/audit'))
      const find = (f: (e: Record<string, unknown>) => boolean) => audit.entries.find(f)
      const ran = find((e) => e.tool === 'run-query' && e.status === 'ok')
      assertEquals([ran.rowCount, ran.client], [2, 'test-client 1.0'])
      assertEquals(find((e) => e.sql === 'delete from sales.orders').status, 'error')
      assert(!find((e) => e.sql === 'select name::int from public.customers').error.includes('User '))
      assertEquals(
        audit.entries.some((e: object) => 'rows' in e),
        false,
      )
      assertEquals(audit.retentionDays, 30)
      await json(await call('/api/mcp/audit', { method: 'POST', body: JSON.stringify({ retentionDays: 7 }) }))
      assertEquals((await json(await call('/api/mcp/audit'))).retentionDays, 7)
      const invalid = await call('/api/mcp/audit', { method: 'POST', body: JSON.stringify({ retentionDays: 5 }) })
      assertEquals((invalid.body?.cancel(), invalid.status), 400)
      await json(await call('/api/mcp/audit', { method: 'DELETE' }))
      assertEquals((await json(await call('/api/mcp/audit'))).entries, [])
    })

    test('mcp: a separate MCP login is used for MCP only', async () => {
      const copy = await json(
        await call('/api/connections', {
          method: 'POST',
          body: JSON.stringify({
            ...pg,
            id: undefined,
            name: 'PG with MCP login',
            mcpLogin: true,
            mcpUser: 'colwerk_mcp_nobody',
            mcpPassword: 'wrong',
          }),
        }),
      )
      assertEquals([copy.hasMcpPassword, 'mcpPassword' in copy], [true, false])
      const res = await call(
        '/mcp',
        {
          method: 'POST',
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name: 'run-query', arguments: { connectionId: copy.id, sql: 'select 1' } },
          }),
        },
        { accept: 'application/json, text/event-stream', authorization: `Bearer ${mcpToken}` },
      )
      const { result } = await json(res)
      assertEquals(result.isError, true)
      assertStringIncludes(result.content[0].text, 'colwerk_mcp_nobody')
      const exec = await call('/api/tabs/t4/execute', {
        method: 'POST',
        body: JSON.stringify({ connectionId: copy.id, sql: 'select 1 as x' }),
      })
      assertEquals((await json(exec)).resultSets[0].rows, [[1]])
      await json(await call('/api/tabs/t4', { method: 'DELETE' }))
      await json(await call(`/api/connections/${copy.id}`, { method: 'DELETE' }))
    })

    test('cancel aborts a running statement', async () => {
      const running = call('/api/tabs/t3/execute', {
        method: 'POST',
        body: JSON.stringify({ connectionId: saved.id, sql: 'select pg_sleep(30)' }),
      })
      await new Promise((r) => setTimeout(r, 500))
      await json(await call('/api/tabs/t3/cancel', { method: 'POST' }))
      const res = await running
      assertEquals(res.status, 400)
      assertStringIncludes((await res.json()).message, 'cancel')
    })

    test('closing a tab and deleting a connection', async () => {
      await json(await call('/api/tabs/t1', { method: 'DELETE' }))
      await json(await call(`/api/connections/${saved.id}`, { method: 'DELETE' }))
      assertEquals(await json(await call('/api/connections')), [])
    })
  })
})
