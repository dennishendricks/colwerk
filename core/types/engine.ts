// Engine manifests (engines/<name>/index.ts): capabilities, the connection dialog's form and the driver info
import type { Dialect, SplitDialect } from '../../engines/index.ts'
import type { ConnectionAuth } from './connection.ts'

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
  /** Two schemas can be compared and the deploy script written (the runtime's `compare.schema`, core/compare). */
  supportsSchemaCompare: boolean
  /** Two tables can be compared and the sync script written (the runtime's `compare`, core/compare/data.ts). */
  supportsDataCompare: boolean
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
  /**
   * Schema objects beyond tables, views and routines the engine lists: introspect requests of the same kind, answered
   * by the catalog method of that name.
   */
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
