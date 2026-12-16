// SSH tunnel through the openssh container of docker-compose.yml to the postgres container (skipped without it).
import { test } from 'bun:test'
import { createHmac } from 'node:crypto'
import { resolve } from 'node:path'
import { assert, assertEquals, assertRejects } from './assert.ts'
import { tlsOptions } from '../core/drivers/tls.ts'
import { hostKeyFingerprint, knownHostKey, trustHostKey } from '../core/connections/ssh-tunnel.ts'
import { AppError, type ConnectionConfig } from '../core/types/index.ts'
import { Workbench } from '../core/session/workbench.ts'
import { reachable } from './helpers.ts'

const ssh = { host: '127.0.0.1', port: 52222 }
const up = await reachable(ssh as ConnectionConfig)

// The database is reached by its compose service name, which only the SSH server can resolve.
const base: ConnectionConfig = {
  id: 'ssh-pg',
  name: 'pg over ssh',
  dialect: 'postgres',
  host: 'postgres',
  port: 5432,
  database: 'dbm',
  user: 'dbm',
  password: 'dbm',
  ssh: true,
  sshHost: ssh.host,
  sshPort: ssh.port,
  sshUser: 'dbm',
  sshAuth: 'password',
  sshSecret: 'dbm',
}

function workbench(config: ConnectionConfig, hostKeys: string[] = []) {
  return new Workbench(
    async () => config,
    async (_, fingerprint) => void hostKeys.push(fingerprint),
  )
}

const select = (wb: Workbench, tab: string, id: string) =>
  wb.execute({ owner: tab, connectionId: id }, 'select 42 as x', 10, 10)

let firstContact: Promise<AppError> | undefined
/**
 * The first connect to the container (not in ~/.ssh/known_hosts) is refused with the fingerprint of its host key,
 * before the login: the wrong password does not matter. Then the key is trusted, as after the user's confirmation.
 */
function trustContainer() {
  const wrong = { ...base, sshSecret: 'nope' }
  return (firstContact ??= assertRejects(() => workbench(wrong).test(wrong), AppError).then((e) => {
    const { fingerprint } = (e as AppError).params as { fingerprint: string }
    assert(trustHostKey(ssh.host, ssh.port, fingerprint))
    return e as AppError
  }))
}

// The driver connects to 127.0.0.1; the workbench passes the original host as `sslServerName` for the check.
test('TLS options carry the server name to check the certificate against', async () => {
  assertEquals(
    (await tlsOptions({ ...base, ssl: true, sslServerName: 'db.example.com' }))?.servername,
    'db.example.com',
  )
})

test('host key fingerprint is the unpadded base64 SHA-256, as OpenSSH prints it', () => {
  // SHA-256 of the empty string.
  assertEquals(hostKeyFingerprint(Buffer.alloc(0)), 'SHA256:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU')
})

test('known_hosts: plain, hashed, bracketed with port, patterns, negations, changed and revoked keys', () => {
  const blobOf = (type: string, data: string) => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(type.length)
    return Buffer.concat([length, Buffer.from(type), Buffer.from(data)])
  }
  const key = blobOf('ssh-ed25519', 'host key')
  const blob = key.toString('base64')
  const other = blobOf('ssh-ed25519', 'other').toString('base64')
  const salt = Buffer.from('salt')
  const hashed = (name: string) =>
    `|1|${salt.toString('base64')}|${createHmac('sha1', salt).update(name).digest('base64')}`
  const check = (lines: string, host: string, port = 22) => knownHostKey(`# comment\n${lines}\n`, host, port, key)
  assertEquals(check(`db.example.com,10.0.0.1 ssh-ed25519 ${blob}`, '10.0.0.1'), 'known')
  assertEquals(check(`[db.example.com]:2222 ssh-ed25519 ${blob}`, 'db.example.com', 2222), 'known')
  assertEquals(check(`db.example.com ssh-ed25519 ${blob}`, 'db.example.com', 2222), undefined)
  assertEquals(check(`${hashed('db.example.com')} ssh-ed25519 ${blob}`, 'db.example.com'), 'known')
  assertEquals(check(`${hashed('other')} ssh-ed25519 ${blob}`, 'db.example.com'), undefined)
  assertEquals(check(`*.example.com ssh-ed25519 ${blob}`, 'db.example.com'), 'known')
  assertEquals(check(`*.example.com,!db.example.com ssh-ed25519 ${blob}`, 'db.example.com'), undefined)
  // Another key of the same type is a changed key; one of another type says nothing (the server has several).
  assertEquals(check(`db.example.com ssh-ed25519 ${other}`, 'db.example.com'), 'changed')
  assertEquals(check(`db.example.com ssh-rsa ${other}`, 'db.example.com'), undefined)
  assertEquals(
    check(`db.example.com ssh-ed25519 ${other}\ndb.example.com ssh-ed25519 ${blob}`, 'db.example.com'),
    'known',
  )
  assertEquals(check(`db.example.com ssh-ed25519 ${blob}\n@revoked * ssh-ed25519 ${blob}`, 'db.example.com'), 'changed')
  assertEquals(check(`@cert-authority db.example.com ssh-ed25519 ${blob}`, 'db.example.com'), undefined)
})

test('only the host key a connect was refused with can be trusted', () => {
  assertEquals(trustHostKey('nowhere.example.com', 22, 'SHA256:chosen-by-the-caller'), false)
})

test.skipIf(!up)('an unknown host key is refused before the login, with its fingerprint to confirm', async () => {
  const error = await trustContainer()
  assertEquals(error.key, 'sshHostKeyUnknown')
  assertEquals([error.params?.host, error.params?.port], [ssh.host, ssh.port])
  assert(String(error.params?.fingerprint).startsWith('SHA256:'))
  await workbench(base).test(base)
})

test.skipIf(!up)('queries run through the tunnel, which is shared and closed with the last session', async () => {
  await trustContainer()
  const hostKeys: string[] = []
  const wb = workbench(base, hostKeys)
  await wb.test(base)
  assertEquals((await select(wb, 'a', base.id)).resultSets[0]!.rows, [[42]])
  assertEquals((await select(wb, 'b', base.id)).resultSets[0]!.rows, [[42]])
  assertEquals(hostKeys.length, 1, 'trust on first use records the host key once')
  assert(hostKeys[0]!.startsWith('SHA256:'))
  const tunnels = (wb as unknown as { connector: { tunnels: Map<string, unknown> } }).connector.tunnels
  assertEquals(tunnels.size, 1)
  await wb.closeAll()
  assertEquals(tunnels.size, 0)
})

test.skipIf(!up)('private key login', async () => {
  const config = {
    ...base,
    sshAuth: 'key' as const,
    sshKeyFile: resolve('docker/ssh/id_ed25519'),
    sshSecret: undefined,
  }
  await trustContainer()
  await workbench(config).test(config)
})

test.skipIf(!up)('a known host key is checked, a changed one is refused', async () => {
  await trustContainer()
  const hostKeys: string[] = []
  await workbench(base, hostKeys).test(base) // test() does not record
  const wb = workbench(base, hostKeys)
  await select(wb, 't', base.id)
  const known = { ...base, sshHostKey: hostKeys[0] }
  await workbench(known).test(known)
  const changed = { ...base, sshHostKey: 'SHA256:AAAA' }
  const error = await assertRejects(() => workbench(changed).test(changed), AppError)
  assertEquals((error as AppError).key, 'sshHostKeyChanged')
  assertEquals((error as AppError).params?.expected, 'SHA256:AAAA')
  await wb.closeAll()
})

test.skipIf(!up)('wrong password and refused forward give readable errors', async () => {
  await trustContainer()
  const wrong = { ...base, sshSecret: 'nope' }
  assertEquals(((await assertRejects(() => workbench(wrong).test(wrong), AppError)) as AppError).key, 'sshAuthFailed')
  const closed = { ...base, host: 'postgres', port: 1 }
  assertEquals(
    ((await assertRejects(() => workbench(closed).test(closed), AppError)) as AppError).key,
    'sshForwardRefused',
  )
})
