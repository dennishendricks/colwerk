// Body of a connection to save or test (POST /api/connections, /api/connections/test) as a zod schema: checked against
// the engine's manifest and normalised to a ConnectionInput
import { isAbsolute } from 'node:path'
import { z } from 'zod'
import { type Dialect, dialects, engines } from '../../engines/index.ts'
import { parseColumnList } from '../mcp/masking.ts'
import { isRemote } from '../transfer/file-formats.ts'
import {
  type ConnectionAuth,
  type ConnectionColor,
  connectionColors,
  type DateFormat,
  dateFormats,
  mcpLoginAuths,
  type SshAuth,
  sshAuths,
} from '../types/index.ts'
import { splitMssqlBackslashes } from './mssql-address.ts'
import { parseSecretRef } from './secrets.ts'
import type { ConnectionInput } from './store.ts'

/** A custom issue with the key of its UI text (and its params): the server answers it as AppError does. */
const keyed = (message: string, key: string, params?: Record<string, string>) => ({
  message,
  params: { key, ...(params && { params }) },
})

// Lenient like the fields of the connection dialog: a value of another type counts as not set.
const text = z
  .custom<string | null>()
  .optional()
  .transform((v) => (typeof v === 'string' && v !== '' ? v : undefined))
/** Secrets: `undefined` keeps the stored one, `''` removes it. */
const secret = z
  .custom<string | null>()
  .optional()
  .transform((v) => (typeof v === 'string' ? v : undefined))
const flag = z
  .custom<boolean | null>()
  .optional()
  .transform((v) => v === true)
/** A switch that is undefined unless set: the default may change. */
const optionalFlag = z
  .custom<boolean | null>()
  .optional()
  .transform((v) => (typeof v === 'boolean' ? v : undefined))
const raw = <T>() => z.custom<T>().optional()

/** Whole number from `min` to `max`; empty is not set, the dialog's number fields may send strings. */
const integer = (min: number, max: number, message: string, key: string) =>
  z
    .custom<number | string | null>()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v === null || v === '') return undefined
      const n = Number(v)
      if (Number.isInteger(n) && n >= min && n <= max) return n
      ctx.addIssue({ code: 'custom', ...keyed(message, key) })
      return z.NEVER
    })

const port = integer(1, 65_535, 'Invalid port', 'invalidPort')

/** Sources of a files connection: absolute paths or s3://, gs://, https:// URLs; trimmed, empty ones and repeats left out. */
export const sourcesField = z
  .custom<string[]>()
  .optional()
  .transform((value, ctx) => {
    if (!Array.isArray(value)) return undefined
    const sources = [
      ...new Set(
        value
          .filter((s) => typeof s === 'string')
          .map((s: string) => s.trim())
          .filter(Boolean),
      ),
    ]
    const invalid = sources.find((source) => !isAbsolute(source) && !isRemote(source))
    if (invalid === undefined) return sources
    ctx.addIssue({
      code: 'custom',
      ...keyed(`Not an absolute path or URL: ${invalid}`, 'invalidSource', { source: invalid }),
    })
    return z.NEVER
  })

const fields = z.object({
  dialect: z.custom<Dialect>((d) => dialects.includes(d as Dialect), 'Unknown dialect'),
  name: text.refine((n) => n !== undefined, keyed('Name is required', 'nameRequired')),
  id: text,
  folder: text,
  host: text,
  port,
  database: text,
  user: text,
  password: secret,
  passwordRef: raw<ConnectionInput['passwordRef']>(),
  auth: text,
  domain: text,
  tenantId: text,
  clientId: text,
  socket: text,
  searchPath: text,
  instanceName: text,
  readOnlyIntent: flag,
  multiSubnetFailover: flag,
  connectRetries: integer(0, 100, 'Invalid number of retries', 'invalidRetries'),
  language: text,
  dateFormat: text.refine((f) => f === undefined || dateFormats.includes(f as DateFormat), 'Invalid date format'),
  ssl: flag,
  sslCa: text,
  sslInsecure: flag,
  sslStrict: flag,
  sslServerName: text,
  file: text,
  readOnly: flag,
  v1Storage: flag,
  region: text,
  sources: raw<string[]>(),
  oauthServerUri: text,
  oauthScope: text,
  ssh: flag,
  sshHost: text,
  // Checked only with SSH on: the dialog keeps the field when SSH is switched off.
  sshPort: raw<number | string | null>(),
  sshUser: text,
  sshAuth: text,
  sshKeyFile: text,
  sshSecret: secret,
  sshSecretRef: raw<ConnectionInput['sshSecretRef']>(),
  sshHostKey: text,
  color: text.refine((c) => c === undefined || connectionColors.includes(c as ConnectionColor), 'Invalid color'),
  confirmWrites: flag,
  checkPlan: optionalFlag,
  scanRowThreshold: integer(1, Number.MAX_SAFE_INTEGER, 'Invalid row threshold', 'invalidThreshold'),
  mcpLogin: flag,
  mcpUser: text,
  mcpPassword: secret,
  mcpExternalAccess: flag,
  requireWhere: optionalFlag,
  maskMcp: optionalFlag,
  maskColumns: raw<string[]>(),
  unmaskColumns: raw<string[]>(),
})

/** What the app sends to save or test a connection. */
export type ConnectionBody = z.input<typeof fields>

/**
 * A connection to save or test: only the fields of its engine and login are kept. A named instance may come in SQL
 * Server's notation `host\instance` (and the login as `DOMAIN\user`).
 */
export const connectionBody = z.preprocess(
  (body) => {
    const dialect = (body as { dialect?: unknown } | null)?.dialect
    const options = dialects.includes(dialect as Dialect) ? engines[dialect as Dialect].form.options : undefined
    return options?.includes('instanceName') ? splitMssqlBackslashes(body as Record<string, unknown>) : body
  },
  fields.transform((b, ctx): ConnectionInput => {
    const fail = (message: string, key?: string) => {
      ctx.addIssue({ code: 'custom', ...(key ? keyed(message, key) : { message }) })
      return z.NEVER
    }
    const driver = engines[b.dialect]
    const { target, options = [] } = driver.form
    const auth = (b.auth ?? driver.auths[0]) as ConnectionAuth | undefined
    if (auth !== undefined && !driver.auths.includes(auth)) return fail('Invalid authentication')
    if (auth === 'entra-service-principal' && !(b.tenantId && b.clientId)) {
      return fail('Tenant ID and client ID are required', 'servicePrincipalRequired')
    }
    if (auth === 'oauth-client' && !b.clientId) return fail('Client ID is required', 'clientIdRequired')
    // Catalog URL (Iceberg, Unity) or workspace (OneLake); the Delta folder.
    if (target === 'catalog' && !b.host) return fail('Address is required', 'addressRequired')
    if (target === 'folder' && !b.file) return fail('Folder is required', 'folderRequired')
    const ssh = b.ssh && driver.capabilities.supportsSsh
    const sshAuth = ssh ? ((b.sshAuth as SshAuth | undefined) ?? 'password') : undefined
    if (sshAuth !== undefined && !sshAuths.includes(sshAuth)) return fail('Invalid SSH login')
    if (ssh && !(b.sshHost && b.sshUser)) return fail('SSH host and user are required', 'sshRequired')
    if (sshAuth === 'key' && !b.sshKeyFile) return fail('Key file is required', 'sshKeyRequired')
    if (ssh && (b.socket || b.instanceName)) {
      return fail('An SSH tunnel cannot be combined with a socket or named instance', 'sshNotCombinable')
    }
    const sshPort = ssh ? port.safeParse(b.sshPort) : undefined
    if (sshPort?.success === false) return fail('Invalid port', 'invalidPort')
    const entra = auth?.startsWith('entra-') ?? false
    const mcpLogin = b.mcpLogin && driver.auths.length > 0 && mcpLoginAuths.includes(auth!)
    const secretRef = (value: unknown) => {
      try {
        return { ref: parseSecretRef(value) }
      } catch {
        return undefined
      }
    }
    const passwordRef = secretRef(b.passwordRef)
    if (!passwordRef) return fail('Invalid secret reference', 'invalidSecretRef')
    const sshSecretRef = !ssh || sshAuth === 'agent' ? { ref: undefined } : secretRef(b.sshSecretRef)
    if (!sshSecretRef) return fail('Invalid secret reference', 'invalidSecretRef')
    const sources = target === 'sources' ? sourcesField.safeParse(b.sources) : undefined
    if (sources?.success === false) {
      ctx.addIssue({ ...sources.error.issues[0]!, code: 'custom' })
      return z.NEVER
    }
    return {
      id: b.id ?? crypto.randomUUID(),
      name: b.name!,
      folder: b.folder?.trim() || undefined,
      dialect: b.dialect,
      host: b.host,
      port: b.port,
      database: b.database,
      user: b.user,
      // undefined = keep stored password, '' = remove it (a reference replaces it)
      password: passwordRef.ref ? '' : b.password,
      passwordRef: passwordRef.ref,
      auth,
      domain: auth === 'windows' ? b.domain : undefined,
      tenantId: entra ? b.tenantId : undefined,
      clientId: entra || auth === 'oauth-client' ? b.clientId : undefined,
      socket: b.socket,
      searchPath: b.searchPath,
      instanceName: b.instanceName,
      readOnlyIntent: b.readOnlyIntent,
      multiSubnetFailover: b.multiSubnetFailover,
      connectRetries: b.connectRetries,
      language: b.language,
      dateFormat: b.dateFormat as DateFormat | undefined,
      ssl: b.ssl,
      sslCa: b.ssl ? b.sslCa : undefined,
      sslInsecure: b.ssl && b.sslInsecure,
      sslStrict: b.ssl && b.sslStrict,
      sslServerName: b.ssl ? b.sslServerName : undefined,
      file: b.file,
      readOnly: b.readOnly,
      v1Storage: b.v1Storage,
      region: options.includes('region') ? b.region : undefined,
      sources: sources?.data,
      oauthServerUri: auth === 'oauth-client' ? b.oauthServerUri : undefined,
      oauthScope: auth === 'oauth-client' ? b.oauthScope : undefined,
      ssh: ssh || undefined,
      sshHost: ssh ? b.sshHost : undefined,
      sshPort: sshPort?.data,
      sshUser: ssh ? b.sshUser : undefined,
      sshAuth,
      sshKeyFile: sshAuth === 'key' ? b.sshKeyFile : undefined,
      // undefined = keep stored secret, '' = remove it (a reference replaces it)
      sshSecret: !ssh || sshAuth === 'agent' || sshSecretRef.ref ? '' : b.sshSecret,
      sshSecretRef: sshSecretRef.ref,
      sshHostKey: ssh ? b.sshHostKey : undefined,
      color: b.color as ConnectionColor | undefined,
      confirmWrites: b.confirmWrites,
      checkPlan: b.checkPlan,
      scanRowThreshold: b.scanRowThreshold,
      mcpLogin: mcpLogin || undefined,
      mcpUser: mcpLogin && auth !== 'token' ? b.mcpUser : undefined,
      // undefined = keep stored MCP password, '' = remove it
      mcpPassword: !mcpLogin ? '' : b.mcpPassword,
      mcpExternalAccess: options.includes('mcpExternalAccess') && b.mcpExternalAccess,
      requireWhere: b.requireWhere,
      maskMcp: b.maskMcp === false ? false : undefined,
      maskColumns: parseColumnList(b.maskColumns),
      unmaskColumns: parseColumnList(b.unmaskColumns),
    }
  }),
)
