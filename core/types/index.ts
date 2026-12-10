// Runtime-agnostic contracts shared by drivers, the server layer and (type-only) the UI.
import type { Dialect, SplitDialect } from '../../engines/index.ts'
import type { QueryParams } from '../sql/params.ts'

/** An engine (engines/<name>/index.ts); `SplitDialect` names the SQL it speaks. */
export type { Dialect }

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
}

export type SessionAction = 'cancel' | 'terminate'

export interface DriverCapabilities {
  /** A running statement can be aborted from another call. */
  supportsCancel: boolean
  /** The database has a schema level between database and tables. */
  supportsSchemas: boolean
  /** Connections need host/port/user (false for embedded databases such as DuckDB and SQLite). */
  supportsNetwork: boolean
  /** The server holds several databases a connection can switch between (the configured one is the default). */
  supportsDatabases: boolean
  /** An open session locks the database for other processes (embedded databases such as DuckDB); the UI offers to disconnect. */
  locksDatabase: boolean
  /** Session monitor: what can be done with other sessions of the server (empty: no monitor, e.g. embedded databases). */
  sessionActions: SessionAction[]
  /** The server can be reached through an SSH tunnel. */
  supportsSsh: boolean
  /** A single DML statement can be tried in a transaction that is rolled back (dry run). */
  supportsDryRun: boolean
  /** Results of plain single-table queries can be edited in the grid (transactional DML). */
  supportsEditing: boolean
  /** Data can be imported into its tables (not the catalogs behind lakehouses). */
  supportsImport: boolean
  /** Its tables and views (an in-memory DuckDB database) can be saved as tables of a DuckDB file (files). */
  saveToDuckdb: boolean
  /** Every database is listed as a schema of the connection (MySQL). */
  databasesAsSchemas: boolean
  /** MCP clients get a sandboxed session unless the connection allows external access (DuckDB, Delta, files). */
  mcpSandbox: boolean
  /** A read-only connection already restricts the session, so the MCP read-only guard is not set again (ClickHouse). */
  readOnlySession: boolean
  /** Schema objects beyond tables, views and routines the engine lists: introspect requests of the same kind. */
  schemaObjects: SchemaObjectKind[]
}

export const schemaObjectKinds = ['sequences', 'triggers', 'types', 'checks'] as const
export type SchemaObjectKind = (typeof schemaObjectKinds)[number]

/**
 * Optional fields of the connection dialog beyond what `ConnectionForm.target` shows; each is a field of
 * ConnectionConfig of the same name, shown under "More options" (`region`: also for S3 sources).
 */
export const connectionOptions = [
  'socket',
  'searchPath',
  'instanceName',
  'connectRetries',
  'language',
  'dateFormat',
  'readOnlyIntent',
  'multiSubnetFailover',
  'sslServerName',
  'sslStrict',
  'region',
  'v1Storage',
  'mcpExternalAccess',
] as const
export type ConnectionOption = (typeof connectionOptions)[number]

/** A label of the connection dialog: keys below `connection.` in the locale files. */
export interface FieldLabel {
  label: string
  help?: string
  placeholder?: string
}

/** How the connection dialog asks for a connection of the engine. */
export interface ConnectionForm {
  /**
   * What the connection points to: a server (host, port, database, login, TLS), a catalog or workspace (an address
   * without port, which takes TLS from its URL), a database file, a folder, or a list of data files and URLs.
   */
  target: 'server' | 'catalog' | 'file' | 'folder' | 'sources'
  /** Label of the address field where it is no host name. */
  host?: FieldLabel
  /** Label of the database field where it means something else (Oracle: service name). */
  database?: FieldLabel
  options?: ConnectionOption[]
  /** With an Entra login the user comes from the token, the user field names the account to suggest (SQL Server). */
  entraUserFromToken?: boolean
  /** What the read-only switch does: `connection.readOnlyHelps.<key>`; undefined: the dialect. */
  readOnlyHelp?: string
}

/** An engine as the server, the app and the MCP tools see it: engines/<name>/index.ts. */
export interface DriverInfo {
  dialect: Dialect
  label: string
  /** The SQL the engine speaks (engines/<name>/dialect.ts); the lakehouses speak DuckDB's. */
  sql: SplitDialect
  defaultPort?: number
  /** Default port with TLS, when it differs (ClickHouse's HTTPS interface). */
  defaultTlsPort?: number
  /** Logins the driver supports (network databases only); the first is the default. */
  auths: ConnectionAuth[]
  capabilities: DriverCapabilities
  /** Driver error codes meaning the connection itself is gone; the session is reopened on next use. */
  connectionLost?: string[]
  form: ConnectionForm
}

export interface DriverStatus extends DriverInfo {
  /** False while a lakehouse's DuckDB extensions still have to be downloaded. */
  installed: boolean
}

/**
 * Unified value model returned by every driver:
 * - BIGINT and DECIMAL/NUMERIC as string (no precision loss)
 * - timestamps/dates as ISO-8601 string
 * - binary data as hex string with `0x` prefix
 * - geometries (DuckDB, PostGIS, MySQL, SQL Server, SpatiaLite) as WKT, prefixed with `SRID=…;` when the value carries an SRID
 * - everything else as JSON-compatible value (number, string, boolean, null, arrays, objects)
 */
export type CellValue = string | number | boolean | null | CellValue[] | { [key: string]: CellValue }

export interface ResultColumn {
  name: string
  /** Database type name as reported by the driver (informational). */
  type: string
}

export interface ResultSet {
  columns: ResultColumn[]
  rows: CellValue[][]
  /** True when more rows existed than `rowLimit`. */
  truncated: boolean
  /**
   * Offset range in the SQL passed to `Session.execute` of the statement that produced this result set; unset when
   * the driver cannot tell (multi-statement batches on MySQL and SQL Server).
   */
  statement?: { from: number; to: number }
}

export interface QueryResult {
  /** Every result set with rows, in order; `rowLimit` applies to each. */
  resultSets: ResultSet[]
  /** Rows affected by DML, when the driver reports it and no result set was returned. */
  affectedRows?: number
  durationMs: number
  /** Transaction state of the session after the statement; undefined if the driver cannot tell. */
  transaction?: TransactionState
  /** The tab's session was lost while idle and reopened before the statement: temp tables and settings are gone. */
  reconnected?: boolean
}

/** `failed`: a statement failed inside the transaction, only `ROLLBACK` is accepted (Postgres, DuckDB, SQL Server `XACT_STATE() = -1`). */
export type TransactionState = 'idle' | 'open' | 'failed'

export interface ExecuteOptions {
  rowLimit: number
  /** Bound variables: each statement's `${name}` uses go to the database as parameters (core/sql/params.ts). */
  params?: QueryParams
}

export interface DatabaseInfo {
  name: string
}

export interface SchemaInfo {
  name: string
}

export interface TableInfo {
  schema: string
  name: string
  kind: 'table' | 'view' | 'materialized view'
  /** Row count from the catalog statistics; null for views or when the statistics are missing. */
  rowEstimate: number | null
  comment: string | null
  /** Partitioning definition (e.g. `RANGE (placed_at)`), null if not partitioned. */
  partitioning: string | null
  /** Index the rows are physically ordered by, null if none. */
  clustering: string | null
}

export interface ColumnInfo {
  name: string
  type: string
  nullable: boolean
  primaryKey: boolean
  /** Set when the column is part of a foreign key. */
  references?: { schema: string; table: string; column: string }
  /** Names of indexes the column participates in (excluding the primary key). */
  indexes: string[]
  comment: string | null
}

export interface IndexInfo {
  name: string
  /** Key columns in index order (expressions of expression indexes where the database reports them). */
  columns: string[]
  unique: boolean
  primary: boolean
}

/** A foreign key; `columns[i]` references `refColumns[i]`. */
export interface ForeignKeyInfo {
  /** Constraint name; empty when the database does not name it (SQLite). */
  name: string
  schema: string
  table: string
  columns: string[]
  refSchema: string
  refTable: string
  refColumns: string[]
}

export interface RoutineInfo {
  name: string
  kind: 'function' | 'procedure'
}

export interface SequenceInfo {
  name: string
}

export interface TriggerInfo {
  name: string
  table: string
  /** Timing and events, e.g. `BEFORE INSERT OR UPDATE`. */
  event: string
}

/** A user-defined type: an enum with its labels, or another type (domain, composite, alias) with a short definition. */
export interface TypeInfo {
  name: string
  /** Labels of an enum in order; null for other types. */
  labels: string[] | null
  /** E.g. `domain integer`, `(x integer, y integer)`; null for enums. */
  definition: string | null
}

export interface CheckInfo {
  name: string
  expression: string
}

export type IntrospectRequest =
  /** Databases the login has access to. */
  | { kind: 'databases' }
  | { kind: 'schemas' }
  | { kind: 'tables'; schema: string }
  | { kind: 'columns'; schema: string; table: string }
  | { kind: 'indexes'; schema: string; table: string }
  | { kind: 'routines'; schema: string }
  /** Foreign keys of a schema (either side in it), or of one table (either side). */
  | { kind: 'foreignKeys'; schema: string; table?: string }
  /** Source of a table, view (also a materialized view) or routine (all overloads of the name); never cached. */
  | { kind: 'ddl'; schema: string; name: string; object: 'table' | 'view' | 'routine' }
  /** Requests of the engine's `schemaObjects`. Triggers of a schema, or of one table. */
  | { kind: 'sequences'; schema: string }
  | { kind: 'triggers'; schema: string; table?: string }
  | { kind: 'types'; schema: string }
  | { kind: 'checks'; schema: string; table: string }

/** A request of a `schemaObjects` kind; drivers answer the kinds their manifest does not list with an empty list. */
export const isSchemaObjectRequest = (
  request: IntrospectRequest,
): request is Extract<IntrospectRequest, { kind: SchemaObjectKind }> =>
  (schemaObjectKinds as readonly string[]).includes(request.kind)

export type IntrospectResult<R extends IntrospectRequest> = R extends { kind: 'databases' }
  ? DatabaseInfo[]
  : R extends { kind: 'schemas' }
    ? SchemaInfo[]
    : R extends { kind: 'tables' }
      ? TableInfo[]
      : R extends { kind: 'columns' }
        ? ColumnInfo[]
        : R extends { kind: 'indexes' }
          ? IndexInfo[]
          : R extends { kind: 'routines' }
            ? RoutineInfo[]
            : R extends { kind: 'foreignKeys' }
              ? ForeignKeyInfo[]
              : R extends { kind: 'sequences' }
                ? SequenceInfo[]
                : R extends { kind: 'triggers' }
                  ? TriggerInfo[]
                  : R extends { kind: 'types' }
                    ? TypeInfo[]
                    : R extends { kind: 'checks' }
                      ? CheckInfo[]
                      : string

/** A session (ClickHouse: a running query) of the database server, as shown by the session monitor. */
export interface ServerSession {
  /** Postgres pid, MySQL processlist id, SQL Server session_id, ClickHouse query_id. */
  id: string
  user: string | null
  database: string | null
  /** Client address. */
  client: string | null
  application: string | null
  /** The engine's state, e.g. `active`, `idle in transaction`, `Query: Sending data`, `suspended`. */
  state: string | null
  /** Runs a statement or holds an open transaction; idle sessions are hidden by default. */
  active: boolean
  /** Seconds in the current state (the statement's runtime while active); null if unknown. */
  seconds: number | null
  query: string | null
  /** What the session waits for, e.g. `Lock: transactionid` or `LCK_M_X`. */
  wait: string | null
  /** Sessions holding the locks this one waits for. */
  blockedBy: string[]
}

/** Receives a streamed result. `rows` is awaited (backpressure); if it rejects, the statement is aborted. */
export interface RowSink {
  columns(columns: ResultColumn[]): void
  rows(rows: CellValue[][]): Promise<void>
}

/** One dedicated database connection. */
export interface Session {
  execute(sql: string, options: ExecuteOptions): Promise<QueryResult>
  /** Streams every row of the first result set to `sink`, without row limit; `params` as in `ExecuteOptions`. */
  stream(sql: string, sink: RowSink, params?: QueryParams): Promise<void>
  /** Aborts the statement currently running in this session (no-op if idle). */
  cancel(): Promise<void>
  /** Whether the session is inside a transaction; undefined if the driver cannot tell. Called between statements only. */
  transactionState(): Promise<TransactionState | undefined>
  introspect<R extends IntrospectRequest>(request: R): Promise<IntrospectResult<R>>
  /** Sessions of the server other than this one (drivers with `sessionActions`). */
  sessions?(): Promise<ServerSession[]>
  /** Cancels the running statement of a server session, or terminates it. */
  stopSession?(id: string, action: SessionAction): Promise<void>
  close(): Promise<void>
}

export interface Driver {
  connect(config: ConnectionConfig): Promise<Session>
}

export class DbError extends Error {
  /** Transaction state after a failed `execute`, set by the workbench. */
  transaction?: TransactionState

  /** `position`: 0-based character offset of the error in the SQL passed to `Session.execute`, if the database reports it. */
  constructor(
    message: string,
    readonly code?: string,
    public position?: number,
  ) {
    super(message)
    this.name = 'DbError'
  }
}

/**
 * A DbError raised by Colwerk itself rather than the database. `key` names its text in the UI's locale files
 * (`errors.<key>`, filled with `params`); `message` stays English for logs, the history and MCP clients.
 */
export class AppError extends DbError {
  readonly params?: Record<string, string | number>

  constructor(
    readonly key: string,
    message: string,
    options: { code?: string; params?: Record<string, string | number> } = {},
  ) {
    super(message, options.code)
    this.params = options.params
  }
}
