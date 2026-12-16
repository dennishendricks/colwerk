// What parseConnection (server/utils/colwerk.ts) makes of a connection request body: normalised fields and the errors
import { test } from 'bun:test'
import { assertEquals } from './assert.ts'
import { httpErrorOf, serverGlobals } from './helpers.ts'

serverGlobals()

// Through a variable, so that type checking (tsconfig.bun.json) does not follow it into the Nitro sources.
const path = '../server/utils/colwerk.ts'
const { parseConnection } = (await import(path)) as {
  parseConnection(body: unknown): Record<string, unknown>
}

const pg = { id: 'c1', name: 'pg', dialect: 'postgres', host: 'db', user: 'u' }
const ssh = { ssh: true, sshHost: 'jump', sshUser: 'me', sshSecret: 'pw' }

test('the error of an invalid body: status, message and key', async () => {
  const cases: [unknown, string, string?][] = [
    [{ ...pg, dialect: 'nope' }, 'Unknown dialect'],
    [{ name: 'no dialect' }, 'Unknown dialect'],
    [undefined, 'Unknown dialect'],
    [{ ...pg, name: '' }, 'Name is required', 'nameRequired'],
    [{ ...pg, port: 0 }, 'Invalid port', 'invalidPort'],
    [{ ...pg, port: '65536' }, 'Invalid port', 'invalidPort'],
    [{ ...pg, port: 5432.5 }, 'Invalid port', 'invalidPort'],
    [{ ...pg, port: 'abc' }, 'Invalid port', 'invalidPort'],
    [{ ...pg, color: 'pink' }, 'Invalid color'],
    [{ ...pg, auth: 'token' }, 'Invalid authentication'],
    [
      { ...pg, auth: 'entra-service-principal', tenantId: 't' },
      'Tenant ID and client ID are required',
      'servicePrincipalRequired',
    ],
    [{ ...pg, dialect: 'mssql', dateFormat: 'xyz' }, 'Invalid date format'],
    [{ ...pg, dialect: 'mssql', connectRetries: -1 }, 'Invalid number of retries', 'invalidRetries'],
    [{ ...pg, dialect: 'mssql', connectRetries: 101 }, 'Invalid number of retries', 'invalidRetries'],
    [
      { name: 'i', dialect: 'iceberg', host: 'https://c', auth: 'oauth-client' },
      'Client ID is required',
      'clientIdRequired',
    ],
    [{ name: 'i', dialect: 'iceberg', auth: 'none' }, 'Address is required', 'addressRequired'],
    [{ name: 'd', dialect: 'delta' }, 'Folder is required', 'folderRequired'],
    [{ ...pg, ...ssh, sshAuth: 'cert' }, 'Invalid SSH login'],
    [{ ...pg, ...ssh, sshUser: '' }, 'SSH host and user are required', 'sshRequired'],
    [{ ...pg, ...ssh, sshAuth: 'key' }, 'Key file is required', 'sshKeyRequired'],
    [
      { ...pg, ...ssh, socket: '/tmp/.s.PGSQL.5432' },
      'An SSH tunnel cannot be combined with a socket or named instance',
      'sshNotCombinable',
    ],
    [{ ...pg, ...ssh, sshPort: 70000 }, 'Invalid port', 'invalidPort'],
    [{ ...pg, scanRowThreshold: 0 }, 'Invalid row threshold', 'invalidThreshold'],
    [{ ...pg, scanRowThreshold: 1.5 }, 'Invalid row threshold', 'invalidThreshold'],
    [
      { ...pg, passwordRef: { provider: '1password', reference: 'nope' } },
      'Invalid secret reference',
      'invalidSecretRef',
    ],
    [{ ...pg, ...ssh, sshSecretRef: { provider: 'vault' } }, 'Invalid secret reference', 'invalidSecretRef'],
  ]
  for (const [body, message, key] of cases) {
    const error = await httpErrorOf(() => parseConnection(body))
    assertEquals([error.statusCode, error.message, error.data], [400, message, key && { key }])
  }
  const source = await httpErrorOf(() => parseConnection({ name: 'f', dialect: 'files', sources: ['data.csv'] }))
  assertEquals(
    [source.statusCode, source.message, source.data],
    [400, 'Not an absolute path or URL: data.csv', { key: 'invalidSource', params: { source: 'data.csv' } }],
  )
})

test('number fields: empty is unset, strings are numbers', () => {
  const unset = parseConnection({ ...pg, port: '', connectRetries: null, scanRowThreshold: '' })
  assertEquals([unset.port, unset.connectRetries, unset.scanRowThreshold], [undefined, undefined, undefined])
  const set = parseConnection({ ...pg, dialect: 'mssql', port: '1433', connectRetries: '0', scanRowThreshold: '500' })
  assertEquals([set.port, set.connectRetries, set.scanRowThreshold], [1433, 0, 500])
  assertEquals(parseConnection({ ...pg, ...ssh, sshPort: '2222' }).sshPort, 2222)
  assertEquals(parseConnection({ ...pg, ...ssh, sshPort: '' }).sshPort, undefined)
})

test('SSH off clears the SSH fields, and an invalid SSH port does not matter then', () => {
  const off = parseConnection({
    ...pg,
    ...ssh,
    ssh: false,
    sshPort: 70000,
    sshAuth: 'key',
    sshKeyFile: '/k',
    sshHostKey: 'h',
  })
  assertEquals(
    [off.ssh, off.sshHost, off.sshPort, off.sshUser, off.sshAuth, off.sshKeyFile, off.sshSecret, off.sshHostKey],
    [undefined, undefined, undefined, undefined, undefined, undefined, '', undefined],
  )
  // Engines without SSH ignore it.
  const duck = parseConnection({ name: 'd', dialect: 'duckdb', file: ':memory:', ...ssh })
  assertEquals([duck.ssh, duck.sshHost, duck.sshSecret], [undefined, undefined, ''])
  const on = parseConnection({ ...pg, ...ssh, sshPort: 22 })
  assertEquals(
    [on.ssh, on.sshHost, on.sshPort, on.sshUser, on.sshAuth, on.sshSecret],
    [true, 'jump', 22, 'me', 'password', 'pw'],
  )
  // The agent needs no secret, a key no secret check: the key file stays only with the key login.
  const agent = parseConnection({ ...pg, ...ssh, sshAuth: 'agent', sshKeyFile: '/k' })
  assertEquals([agent.sshAuth, agent.sshSecret, agent.sshKeyFile], ['agent', '', undefined])
})

test("secrets: undefined keeps the stored one, '' removes it, a reference replaces it", () => {
  assertEquals(parseConnection(pg).password, undefined)
  assertEquals(parseConnection({ ...pg, password: '' }).password, '')
  assertEquals(parseConnection({ ...pg, password: 'pw' }).password, 'pw')
  const ref = parseConnection({ ...pg, password: 'pw', passwordRef: { provider: 'bitwarden-sm', secretId: ' s1 ' } })
  assertEquals([ref.password, ref.passwordRef], ['', { provider: 'bitwarden-sm', secretId: 's1' }])
  const { sshSecret: _, ...keep } = ssh
  assertEquals(parseConnection({ ...pg, ...keep }).sshSecret, undefined)
  assertEquals(parseConnection({ ...pg, ...ssh, sshSecret: '' }).sshSecret, '')
  const sshRef = parseConnection({ ...pg, ...ssh, sshSecretRef: { provider: 'bitwarden-sm', secretId: 's2' } })
  assertEquals([sshRef.sshSecret, sshRef.sshSecretRef], ['', { provider: 'bitwarden-sm', secretId: 's2' }])
  // MCP login: off removes the stored MCP password, on keeps it unless one is sent.
  assertEquals(parseConnection({ ...pg, mcpPassword: 'x' }).mcpPassword, '')
  const mcp = parseConnection({ ...pg, mcpLogin: true, mcpUser: 'ro' })
  assertEquals([mcp.mcpLogin, mcp.mcpUser, mcp.mcpPassword], [true, 'ro', undefined])
  assertEquals(parseConnection({ ...pg, mcpLogin: true, mcpPassword: 'm' }).mcpPassword, 'm')
})

test("SQL Server's host\\instance and DOMAIN\\user are split, only for SQL Server", () => {
  const ms = parseConnection({ ...pg, dialect: 'mssql', host: 'srv\\SQLEXPRESS', user: 'CORP\\jane' })
  assertEquals(
    [ms.host, ms.instanceName, ms.auth, ms.domain, ms.user],
    ['srv', 'SQLEXPRESS', 'windows', 'CORP', 'jane'],
  )
  // Entra logins take the user as it is.
  const entra = parseConnection({ ...pg, dialect: 'mssql', auth: 'entra-interactive', user: 'CORP\\jane' })
  assertEquals([entra.user, entra.domain], ['CORP\\jane', undefined])
  const other = parseConnection({ ...pg, host: 'srv\\x', user: 'CORP\\jane' })
  assertEquals(
    [other.host, other.instanceName, other.user, other.auth],
    ['srv\\x', undefined, 'CORP\\jane', 'password'],
  )
})

test('defaults and fields of other logins and engines are dropped', () => {
  const c = parseConnection({
    name: 'pg',
    dialect: 'postgres',
    folder: '  ',
    domain: 'CORP',
    tenantId: 't',
    clientId: 'c',
    sslCa: '/ca',
    sslInsecure: true,
    sources: ['/a.csv'],
    region: 'eu',
    checkPlan: 'yes',
    maskMcp: true,
    maskColumns: [' a ', '', 1, 'b'],
  })
  assertEquals(typeof c.id, 'string')
  assertEquals(
    [c.auth, c.folder, c.domain, c.tenantId, c.clientId, c.sslCa, c.sslInsecure, c.sources, c.region, c.checkPlan],
    ['password', undefined, undefined, undefined, undefined, undefined, false, undefined, undefined, undefined],
  )
  assertEquals([c.maskMcp, c.maskColumns, c.unmaskColumns], [undefined, ['a', 'b'], undefined])
  const ssl = parseConnection({ ...pg, ssl: true, sslCa: '/ca', sslInsecure: true, folder: ' Prod ' })
  assertEquals([ssl.ssl, ssl.sslCa, ssl.sslInsecure, ssl.folder], [true, '/ca', true, 'Prod'])
  const files = parseConnection({
    name: 'f',
    dialect: 'files',
    auth: 's3',
    region: 'eu',
    sources: [' /a.csv ', '/a.csv', 3, ''],
  })
  assertEquals([files.sources, files.region], [['/a.csv'], 'eu'])
})
