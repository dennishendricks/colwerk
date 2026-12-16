// Server singletons (connection store, workbench), dbCall error mapping and validation of connection request bodies
import {
  AppError,
  type ConnectionAuth,
  type ConnectionColor,
  connectionColors,
  type ConnectionInput,
  ConnectionStore,
  type DateFormat,
  dateFormats,
  DbError,
  type Dialect,
  drivers,
  type ConnectionImportSource,
  importSources,
  mcpConfig,
  mcpLoginAuths,
  type ParamType,
  paramTypes,
  parseColumnList,
  parseSecretRef,
  type QueryParams,
  type SshAuth,
  splitMssqlBackslashes,
  sshAuths,
  Workbench,
} from '#core'
import type { H3Event } from 'h3'
import { isAbsolute } from 'node:path'
import { isRemote } from '../../core/transfer/file-formats.ts'

export const store = new ConnectionStore()
// MCP sessions have ids `mcp:<connectionId>` where they log in differently, and for queries (server/utils/mcp.ts).
export const workbench = new Workbench(
  async (id) => (id.startsWith('mcp:') ? mcpConfig(await store.get(id.slice(4))) : store.get(id)),
  (id, fingerprint) => store.setSshHostKey(id.replace(/^mcp:/, ''), fingerprint),
)

/** Closes the sessions of a connection, the editor's and the MCP clients'. */
export const closeSessions = (id: string) =>
  Promise.all([workbench.closeConnection(id), workbench.closeConnection(`mcp:${id}`)])

/**
 * Maps database errors to 400 with the driver message; everything else stays a 500. Errors of Colwerk
 * itself carry their `key` and `params`, so the UI can show them in its language.
 */
export async function dbCall<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (e) {
    if (e instanceof DbError) {
      throw createError({
        statusCode: 400,
        message: e.message,
        data: {
          code: e.code,
          position: e.position,
          transaction: e.transaction,
          ...(e instanceof AppError && { key: e.key, params: e.params }),
        },
      })
    }
    throw e
  }
}

/** Runs `fn` if the client goes away (reload, window closed) before the response is sent. */
export function onClientGone(event: H3Event, fn: () => unknown) {
  const res = event.node.res
  res.once('close', () => res.writableFinished || fn())
}

/** Database other than the connection's default; undefined (or empty) is the default. */
export function parseDatabase(database: unknown): string | undefined {
  if (database === undefined || database === null || database === '') return undefined
  if (typeof database !== 'string') throw createError({ statusCode: 400, message: 'Invalid database' })
  return database
}

/** Bound variables of a query (core/sql/params.ts): by name, each with a type and a string value or null. */
export function parseParams(value: unknown): QueryParams | undefined {
  if (value === undefined || value === null) return undefined
  const invalid = () => createError({ statusCode: 400, message: 'Invalid params' })
  if (typeof value !== 'object' || Array.isArray(value)) throw invalid()
  const params: QueryParams = {}
  for (const [name, p] of Object.entries(value)) {
    const { type, value: v } = (p ?? {}) as { type?: unknown; value?: unknown }
    if (!paramTypes.includes(type as ParamType) || (v !== null && typeof v !== 'string')) throw invalid()
    params[name] = { type: type as ParamType, value: v }
  }
  return params
}

/** Sources of a files connection: absolute paths or s3://, gs://, https:// URLs. */
export function parseSources(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const sources = [
    ...new Set(
      value
        .filter((s) => typeof s === 'string')
        .map((s: string) => s.trim())
        .filter(Boolean),
    ),
  ]
  for (const source of sources) {
    if (!isAbsolute(source) && !isRemote(source)) {
      throw createError({
        statusCode: 400,
        message: `Not an absolute path or URL: ${source}`,
        data: { key: 'invalidSource', params: { source } },
      })
    }
  }
  return sources
}

export function parseConnection(body: unknown): ConnectionInput {
  const raw = (body ?? {}) as Record<string, unknown>
  const dialect = raw.dialect as Dialect
  const driver = drivers.find((d) => d.dialect === dialect)
  if (!driver) throw createError({ statusCode: 400, message: 'Unknown dialect' })
  const { target, options = [] } = driver.form
  // Named instances come with SQL Server's notation `host\instance` (and `DOMAIN\user`).
  const b = options.includes('instanceName') ? splitMssqlBackslashes(raw) : raw
  const str = (k: string) => (typeof b[k] === 'string' && b[k] !== '' ? (b[k] as string) : undefined)
  if (!str('name')) throw createError({ statusCode: 400, message: 'Name is required', data: { key: 'nameRequired' } })
  const port = b.port === undefined || b.port === null || b.port === '' ? undefined : Number(b.port)
  if (port !== undefined && !(Number.isInteger(port) && port > 0 && port < 65536)) {
    throw createError({ statusCode: 400, message: 'Invalid port', data: { key: 'invalidPort' } })
  }
  const color = str('color') as ConnectionColor | undefined
  if (color !== undefined && !connectionColors.includes(color)) {
    throw createError({ statusCode: 400, message: 'Invalid color' })
  }
  const auth = (str('auth') ?? driver.auths[0]) as ConnectionAuth | undefined
  if (auth !== undefined && !driver.auths.includes(auth)) {
    throw createError({ statusCode: 400, message: 'Invalid authentication' })
  }
  if (auth === 'entra-service-principal' && !(str('tenantId') && str('clientId'))) {
    throw createError({
      statusCode: 400,
      message: 'Tenant ID and client ID are required',
      data: { key: 'servicePrincipalRequired' },
    })
  }
  const dateFormat = str('dateFormat') as DateFormat | undefined
  if (dateFormat !== undefined && !dateFormats.includes(dateFormat)) {
    throw createError({ statusCode: 400, message: 'Invalid date format' })
  }
  const connectRetries =
    b.connectRetries === undefined || b.connectRetries === null || b.connectRetries === ''
      ? undefined
      : Number(b.connectRetries)
  if (
    connectRetries !== undefined &&
    !(Number.isInteger(connectRetries) && connectRetries >= 0 && connectRetries <= 100)
  ) {
    throw createError({ statusCode: 400, message: 'Invalid number of retries', data: { key: 'invalidRetries' } })
  }
  if (auth === 'oauth-client' && !str('clientId')) {
    throw createError({ statusCode: 400, message: 'Client ID is required', data: { key: 'clientIdRequired' } })
  }
  // Catalog URL (Iceberg, Unity) or workspace (OneLake); the Delta folder.
  if (target === 'catalog' && !str('host')) {
    throw createError({ statusCode: 400, message: 'Address is required', data: { key: 'addressRequired' } })
  }
  if (target === 'folder' && !str('file')) {
    throw createError({ statusCode: 400, message: 'Folder is required', data: { key: 'folderRequired' } })
  }
  const ssh = b.ssh === true && driver.capabilities.supportsSsh
  const sshAuth = ssh ? ((str('sshAuth') as SshAuth | undefined) ?? 'password') : undefined
  if (sshAuth !== undefined && !sshAuths.includes(sshAuth)) {
    throw createError({ statusCode: 400, message: 'Invalid SSH login' })
  }
  if (ssh && !(str('sshHost') && str('sshUser'))) {
    throw createError({ statusCode: 400, message: 'SSH host and user are required', data: { key: 'sshRequired' } })
  }
  if (sshAuth === 'key' && !str('sshKeyFile')) {
    throw createError({ statusCode: 400, message: 'Key file is required', data: { key: 'sshKeyRequired' } })
  }
  if (ssh && (str('socket') || str('instanceName'))) {
    throw createError({
      statusCode: 400,
      message: 'An SSH tunnel cannot be combined with a socket or named instance',
      data: { key: 'sshNotCombinable' },
    })
  }
  const sshPort = b.sshPort === undefined || b.sshPort === null || b.sshPort === '' ? undefined : Number(b.sshPort)
  if (ssh && sshPort !== undefined && !(Number.isInteger(sshPort) && sshPort > 0 && sshPort < 65536)) {
    throw createError({ statusCode: 400, message: 'Invalid port', data: { key: 'invalidPort' } })
  }
  const scanRowThreshold =
    b.scanRowThreshold === undefined || b.scanRowThreshold === null || b.scanRowThreshold === ''
      ? undefined
      : Number(b.scanRowThreshold)
  if (scanRowThreshold !== undefined && !(Number.isInteger(scanRowThreshold) && scanRowThreshold >= 1)) {
    throw createError({ statusCode: 400, message: 'Invalid row threshold', data: { key: 'invalidThreshold' } })
  }
  const entra = auth?.startsWith('entra-') ?? false
  const mcpLogin = b.mcpLogin === true && driver.auths.length > 0 && mcpLoginAuths.includes(auth!)
  const secretRef = (value: unknown) => {
    try {
      return parseSecretRef(value)
    } catch {
      throw createError({ statusCode: 400, message: 'Invalid secret reference', data: { key: 'invalidSecretRef' } })
    }
  }
  const passwordRef = secretRef(b.passwordRef)
  const sshSecretRef = !ssh || sshAuth === 'agent' ? undefined : secretRef(b.sshSecretRef)
  return {
    id: str('id') ?? crypto.randomUUID(),
    name: str('name')!,
    folder: str('folder')?.trim() || undefined,
    dialect,
    host: str('host'),
    port,
    database: str('database'),
    user: str('user'),
    // undefined = keep stored password, '' = remove it (a reference replaces it)
    password: passwordRef ? '' : typeof b.password === 'string' ? b.password : undefined,
    passwordRef,
    auth,
    domain: auth === 'windows' ? str('domain') : undefined,
    tenantId: entra ? str('tenantId') : undefined,
    clientId: entra || auth === 'oauth-client' ? str('clientId') : undefined,
    socket: str('socket'),
    searchPath: str('searchPath'),
    instanceName: str('instanceName'),
    readOnlyIntent: b.readOnlyIntent === true,
    multiSubnetFailover: b.multiSubnetFailover === true,
    connectRetries,
    language: str('language'),
    dateFormat,
    ssl: b.ssl === true,
    sslCa: b.ssl === true ? str('sslCa') : undefined,
    sslInsecure: b.ssl === true && b.sslInsecure === true,
    sslStrict: b.ssl === true && b.sslStrict === true,
    sslServerName: b.ssl === true ? str('sslServerName') : undefined,
    file: str('file'),
    readOnly: b.readOnly === true,
    v1Storage: b.v1Storage === true,
    region: options.includes('region') ? str('region') : undefined,
    sources: target === 'sources' ? parseSources(b.sources) : undefined,
    oauthServerUri: auth === 'oauth-client' ? str('oauthServerUri') : undefined,
    oauthScope: auth === 'oauth-client' ? str('oauthScope') : undefined,
    ssh: ssh || undefined,
    sshHost: ssh ? str('sshHost') : undefined,
    sshPort: ssh ? sshPort : undefined,
    sshUser: ssh ? str('sshUser') : undefined,
    sshAuth,
    sshKeyFile: sshAuth === 'key' ? str('sshKeyFile') : undefined,
    // undefined = keep stored secret, '' = remove it (a reference replaces it)
    sshSecret:
      !ssh || sshAuth === 'agent' || sshSecretRef ? '' : typeof b.sshSecret === 'string' ? b.sshSecret : undefined,
    sshSecretRef,
    sshHostKey: ssh ? str('sshHostKey') : undefined,
    color,
    confirmWrites: b.confirmWrites === true,
    checkPlan: typeof b.checkPlan === 'boolean' ? b.checkPlan : undefined,
    scanRowThreshold,
    mcpLogin: mcpLogin || undefined,
    mcpUser: mcpLogin && auth !== 'token' ? str('mcpUser') : undefined,
    // undefined = keep stored MCP password, '' = remove it
    mcpPassword: !mcpLogin ? '' : typeof b.mcpPassword === 'string' ? b.mcpPassword : undefined,
    mcpExternalAccess: options.includes('mcpExternalAccess') && b.mcpExternalAccess === true,
    requireWhere: typeof b.requireWhere === 'boolean' ? b.requireWhere : undefined,
    maskMcp: b.maskMcp === false ? false : undefined,
    maskColumns: parseColumnList(b.maskColumns),
    unmaskColumns: parseColumnList(b.unmaskColumns),
  }
}

/** The import source named in a request body. */
export function importSource(source: unknown): ConnectionImportSource {
  if (!importSources.includes(source as ConnectionImportSource)) {
    throw createError({ statusCode: 400, message: 'Unknown import source' })
  }
  return source as ConnectionImportSource
}
