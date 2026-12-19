// Connections as stored and edited: logins, SSH, secrets from password managers and every field of a connection
import type { Dialect } from '../../engines/index.ts'
import type { ParamType } from '../sql/params.ts'

/** Marking colors for connections, e.g. red for production. */
export const connectionColors = ['red', 'orange', 'yellow', 'green', 'blue', 'purple'] as const
export type ConnectionColor = (typeof connectionColors)[number]

/**
 * Login of a network connection (default `password`):
 * - `windows`: SQL Server Windows login over NTLM with `domain`, `user` and `password`
 * - `entra-default`: Microsoft Entra token from the environment (Azure CLI `az login`, Azure PowerShell, azd, environment variables)
 * - `entra-interactive`: Microsoft Entra login in the system browser (with MFA); `user` is the account to suggest
 * - `entra-service-principal`: Microsoft Entra application with `clientId`, `tenantId` and the client secret in `password`
 * - `token`: bearer token (e.g. a Databricks personal access token) in `password`; also the bearer token for
 *   `https://` sources of files connections
 * - `oauth-client`: OAuth2 client credentials with `clientId` and the client secret in `password`
 * - `s3`: S3 access key ID in `user`, secret in `password` (files connections)
 * - `gcs`: Google Cloud Storage HMAC key ID in `user`, secret in `password` (files connections)
 * - `none`: no login (e.g. a local Iceberg REST catalog)
 */
export const connectionAuths = [
  'password',
  'windows',
  'entra-default',
  'entra-interactive',
  'entra-service-principal',
  'token',
  'oauth-client',
  'none',
  's3',
  'gcs',
] as const
export type ConnectionAuth = (typeof connectionAuths)[number]

/** The Microsoft Entra logins (see ConnectionAuth). */
export const entraAuths: ConnectionAuth[] = ['entra-default', 'entra-interactive', 'entra-service-principal']

/** Logins that can have a separate login for MCP clients (same method, other user and password or token). */
export const mcpLoginAuths: ConnectionAuth[] = ['password', 'windows', 'token']

/** SQL Server: order of day, month and year when strings are converted to dates. */
export const dateFormats = ['mdy', 'dmy', 'ymd', 'ydm', 'myd', 'dym'] as const
export type DateFormat = (typeof dateFormats)[number]

/** How the SSH tunnel logs in: `sshSecret` is the password or the passphrase of the key; `agent` uses SSH_AUTH_SOCK. */
export const sshAuths = ['password', 'key', 'agent'] as const
export type SshAuth = (typeof sshAuths)[number]

/** Password managers a secret can be read from at connect time (core/connections/secrets.ts). */
export const secretProviders = ['1password', 'bitwarden', 'bitwarden-sm', 'keepassxc'] as const
export type SecretProvider = (typeof secretProviders)[number]

/**
 * Where a secret is read at connect time instead of being stored by Colwerk (core/connections/secrets.ts):
 * - `1password`: secret reference `op://vault/item/field`
 * - `bitwarden`: field of an item (`password` by default, `username`, `notes` or a custom field)
 * - `bitwarden-sm`: secret of Bitwarden Secrets Manager
 * - `keepassxc`: attribute (`Password` by default) of an entry, given by its path in the database
 */
export type SecretRef =
  | { provider: '1password'; reference: string }
  | { provider: 'bitwarden'; item: string; field?: string }
  | { provider: 'bitwarden-sm'; secretId: string }
  | { provider: 'keepassxc'; database: string; entry: string; attribute?: string; keyFile?: string }

export interface ConnectionConfig {
  id: string
  name: string
  /** Folder in the connection list (one level, empty = top level). */
  folder?: string
  dialect: Dialect
  /** Network databases: server name. Iceberg: URL of the REST catalog; Unity: URL of the workspace; OneLake: workspace.
   * Files: endpoint of S3-compatible storage (optional). */
  host?: string
  port?: number
  /** Iceberg: warehouse; Unity: default catalog; OneLake: default lakehouse; Oracle: service name; HANA: tenant database. */
  database?: string
  user?: string
  password?: string
  /** Instead of `password`: read from a password manager on every connect, never stored. */
  passwordRef?: SecretRef
  /** Network databases: how the login is authenticated (see ConnectionAuth); undefined = `password`. */
  auth?: ConnectionAuth
  /** SQL Server Windows login: domain of the account. */
  domain?: string
  /** Entra: directory (tenant) ID; optional except for service principals. */
  tenantId?: string
  /** Entra: application (client) ID; optional except for service principals. */
  clientId?: string
  /** PostgreSQL, MySQL: Unix socket (PostgreSQL: its directory; MySQL on Windows: named pipe) instead of host and port. */
  socket?: string
  /** PostgreSQL: `search_path` of the session. */
  searchPath?: string
  /** SQL Server: named instance, resolved through the SQL Server Browser service instead of the port. */
  instanceName?: string
  /** SQL Server: request read-only access (ApplicationIntent=ReadOnly), e.g. for readable Availability Group replicas. */
  readOnlyIntent?: boolean
  /** SQL Server: MultiSubnetFailover=True for faster reconnects to Availability Group listeners. */
  multiSubnetFailover?: boolean
  /** SQL Server: login retries on transient errors (driver default 3), e.g. while Azure SQL serverless resumes. */
  connectRetries?: number
  /** SQL Server: session language (`SET LANGUAGE`), e.g. `Deutsch`. */
  language?: string
  /** SQL Server: session date format (`SET DATEFORMAT`). */
  dateFormat?: DateFormat
  ssl?: boolean
  /** TLS: path to the CA certificate (PEM) the server certificate must chain to, instead of the system CAs (self-signed servers). */
  sslCa?: string
  /** TLS: skip certificate verification (encrypted, but open to man-in-the-middle). */
  sslInsecure?: boolean
  /** SQL Server TLS: TDS 8.0 strict encryption (TLS before the login handshake, required by some SQL Server 2022 / Azure setups). */
  sslStrict?: boolean
  /** SQL Server TLS: host name the server certificate must be issued for, when connecting through an IP address or alias. */
  sslServerName?: string
  /** DuckDB, SQLite: path to the database file, or `:memory:`. Delta: folder of the Delta tables (or of one table). */
  file?: string
  /** Read-only connection: DuckDB and SQLite open the file read-only, PostgreSQL, MySQL and ClickHouse restrict the session; on every engine the workbench refuses statements that may write (see core/sql/guard.ts). */
  readOnly?: boolean
  /** DuckDB: create a new database file in the storage format of DuckDB 1.4, so that DuckDB 1.x can open it. */
  v1Storage?: boolean
  /** Unity Catalog: AWS region of the S3 storage the tables are in. Files: S3 region. */
  region?: string
  /** Files: data files (absolute paths) and URLs (s3://, gs://, https://), each shown as a view. */
  sources?: string[]
  /** Iceberg `oauth-client`: token endpoint; undefined = `<catalog URL>/v1/oauth/tokens`. */
  oauthServerUri?: string
  /** Iceberg `oauth-client`: requested scope, e.g. `PRINCIPAL_ROLE:ALL` (Apache Polaris). */
  oauthScope?: string
  /** Network databases: reach the server through an SSH tunnel (not with `socket` or `instanceName`). */
  ssh?: boolean
  sshHost?: string
  /** undefined = 22 */
  sshPort?: number
  sshUser?: string
  sshAuth?: SshAuth
  /** Auth `key`: path to the private key file. */
  sshKeyFile?: string
  /** Password (auth `password`) or passphrase of the key (auth `key`); stored like `password`. */
  sshSecret?: string
  /** Instead of `sshSecret`: read from a password manager on every connect, never stored. */
  sshSecretRef?: SecretRef
  /** SHA256 fingerprint of the SSH server's host key, recorded on the first connect (trust on first use). */
  sshHostKey?: string
  /** Marks the connection in the UI (connection list, tabs, query toolbar). */
  color?: ConnectionColor
  /** Ask before running statements that may write (UI only; the database itself is not restricted). */
  confirmWrites?: boolean
  /** Warn before running a query whose execution plan reads a large table completely (UI); undefined = as `confirmWrites`. */
  checkPlan?: boolean
  /** Rows from which a full scan is warned about; undefined = 1,000,000. */
  scanRowThreshold?: number
  /** Network logins `mcpLoginAuths`: MCP clients log in with `mcpUser` and `mcpPassword` instead of `user` and `password`, never with those. */
  mcpLogin?: boolean
  mcpUser?: string
  /** Password or token of the MCP login; stored like `password`. */
  mcpPassword?: string
  /** DuckDB, Delta and files: MCP queries run in the editor's database instance and may read files and URLs; off = in a sandbox (see mcpSandbox). */
  mcpExternalAccess?: boolean
  /** Set for sessions of MCP clients only (core/mcp/session.ts), never stored: DuckDB opens the database in an instance of its own, read-only and without access to files and URLs; Delta and files only to their own files. */
  mcpSandbox?: boolean
  /** Set for sessions of MCP clients only (core/mcp/session.ts), never stored: the driver refuses several statements in one call where it can (MySQL). */
  singleStatements?: boolean
  /** Stop UPDATE and DELETE without WHERE and TRUNCATE before running them (UI only); undefined = as `confirmWrites`. */
  requireWhere?: boolean
  /** Mask PII columns in the answers of MCP tools and refuse queries naming them (core/mcp/masking.ts); undefined = on. */
  maskMcp?: boolean
  /** Always masked, in addition to the patterns of the settings: `column`, `table.column` or `schema.table.column`. */
  maskColumns?: string[]
  /** Never masked, even if a pattern matches; same notation. */
  unmaskColumns?: string[]
  /** Values of the query variables `${name}`, defaults of every tab on the connection; kept when the dialog saves. */
  variables?: Record<string, StoredVariable>
}

/** A query variable's value and, when it is bound as a parameter, its type; without one it is inserted as SQL text. */
export interface StoredVariable {
  value: string
  type?: ParamType
}
