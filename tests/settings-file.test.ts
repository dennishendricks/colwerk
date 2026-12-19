// Settings file (core/data/settings-file.ts): secrets sealed with a passphrase, preview and import of connections, history merge
import { expect, test } from 'bun:test'
import { assertEquals } from './assert.ts'
import type { ConnectionSummary } from '../core/connections/store.ts'
import type { HistoryEntry } from '../core/data/history.ts'
import {
  mergeHistory,
  parseSettingsFile,
  planSettingsImport,
  previewSettingsFile,
  writeSettingsFile,
} from '../core/data/settings-file.ts'
import type { ConnectionConfig } from '../core/types/index.ts'

const pg: ConnectionConfig = {
  id: 'pg-1',
  name: 'Production',
  dialect: 'postgres',
  host: 'db.example.com',
  port: 5432,
  database: 'app',
  user: 'admin',
  password: 's3cret',
  ssl: true,
  sslInsecure: true,
  maskColumns: ['email'],
  variables: { tenant: { value: '42' } },
}
const duck: ConnectionConfig = { id: 'duck-1', name: 'Local', dialect: 'duckdb', file: '/tmp/a.duckdb' }

const summary = ({ password, sshSecret, mcpPassword, ...c }: ConnectionConfig): ConnectionSummary => ({
  ...c,
  hasPassword: !!password,
  hasSshSecret: !!sshSecret,
  hasMcpPassword: !!mcpPassword,
})

const entry = (id: string, connectionId: string, executedAt: string): HistoryEntry => ({
  id,
  connectionId,
  sql: `SELECT ${id}`,
  executedAt,
})

test('settings file: without a passphrase no secret, trust settings kept', async () => {
  const file = await writeSettingsFile({ connections: [pg] })
  expect(file.secrets).toBeUndefined()
  expect(JSON.stringify(file)).not.toContain('s3cret')
  expect(file.connections?.[0]).toMatchObject({ id: 'pg-1', sslInsecure: true, maskColumns: ['email'] })
})

test('settings file: secrets sealed with the passphrase, only it opens them', async () => {
  const file = parseSettingsFile(JSON.parse(JSON.stringify(await writeSettingsFile({ connections: [pg] }, 'pass'))))
  expect(JSON.stringify(file)).not.toContain('s3cret')
  const plan = await planSettingsImport(file, [], { add: ['pg-1'], replace: [] }, 'pass')
  expect(plan.save[0]?.input).toMatchObject({ id: 'pg-1', password: 's3cret', variables: pg.variables })
  await expect(planSettingsImport(file, [], { add: ['pg-1'], replace: [] }, 'wrong')).rejects.toMatchObject({
    key: 'passphraseWrong',
  })
  // Without the passphrase the connections come without their secrets.
  const plain = await planSettingsImport(file, [], { add: ['pg-1'], replace: [] })
  expect(plain.save[0]?.input.password).toBeUndefined()
})

test('settings file: refuses other files and newer versions, drops invalid entries', () => {
  expect(() => parseSettingsFile({ format: 'colwerk-connections', version: 1 })).toThrow()
  expect(() => parseSettingsFile({ format: 'colwerk-settings', version: 99 })).toThrow()
  const file = parseSettingsFile({
    format: 'colwerk-settings',
    version: 1,
    connections: [{ ...pg, password: 'plain' }, { name: 'no id' }],
    history: [entry('1', 'pg-1', '2026-01-01T00:00:00Z'), { id: 2 }],
  })
  // A secret in the clear is never taken from the connections.
  assertEquals(
    file.connections?.map((c) => [c.id, 'password' in c]),
    [['pg-1', false]],
  )
  expect(file.history?.length).toBe(1)
})

test('settings file: preview marks new, existing and conflicting connections and snippets', async () => {
  const file = await writeSettingsFile({
    connections: [pg, duck, { ...duck, id: 'duck-2', name: 'Other', file: '/tmp/b.duckdb' }],
    snippets: [{ id: 's', name: 'users', sql: 'SELECT 1' }],
  })
  // pg matches by server and login (other id) with other settings; duck matches by id with the same settings.
  const local = [summary({ ...pg, id: 'local-pg', sslInsecure: false }), summary(duck)]
  const preview = previewSettingsFile(file, '/x.json', local, [{ id: 'other', name: 'users', sql: 'SELECT 2' }])
  assertEquals(
    preview.connections.map((c) => [c.connection.name, c.status, c.local]),
    [
      ['Production', 'conflict', 'Production'],
      ['Local', 'existing', 'Local'],
      ['Other', 'new', undefined],
    ],
  )
  assertEquals(preview.parts, ['connections', 'snippets'])
  assertEquals(preview.snippets, [{ name: 'users', existing: true }])
})

test('settings file: replaced connections keep the local id, the history follows them', async () => {
  const file = await writeSettingsFile({
    connections: [pg, duck],
    history: [entry('1', 'pg-1', '2026-01-02T00:00:00Z'), entry('2', 'duck-1', '2026-01-01T00:00:00Z')],
  })
  const local = [summary({ ...pg, id: 'local-pg' })]
  // Skipped: the new DuckDB connection, so its history entry is dropped.
  const plan = await planSettingsImport(file, local, { add: [], replace: ['pg-1'] })
  assertEquals(
    plan.save.map((s) => [s.input.id, s.replaces]),
    [['local-pg', true]],
  )
  assertEquals(
    plan.history.map((e) => [e.id, e.connectionId]),
    [['1', 'local-pg']],
  )
  // Not chosen: a matching connection stays as it is, its history still comes along.
  const kept = await planSettingsImport(file, local, { add: ['duck-1'], replace: [] })
  assertEquals(
    kept.save.map((s) => s.input.id),
    ['duck-1'],
  )
  assertEquals(
    kept.history.map((e) => e.connectionId),
    ['local-pg', 'duck-1'],
  )
})

test('settings file: history merged newest first, each entry once, cut to the limit', () => {
  const local = [entry('a', 'c', '2026-01-03T00:00:00Z'), entry('b', 'c', '2026-01-01T00:00:00Z')]
  const imported = [entry('b', 'c', '2026-01-01T00:00:00Z'), entry('c', 'c', '2026-01-02T00:00:00Z')]
  assertEquals(
    mergeHistory(local, imported, 10).map((e) => e.id),
    ['a', 'c', 'b'],
  )
  assertEquals(
    mergeHistory(local, imported, 2).map((e) => e.id),
    ['a', 'c'],
  )
})
