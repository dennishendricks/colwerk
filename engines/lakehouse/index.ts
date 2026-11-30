// Lakehouse formats and data files, read through DuckDB and its extensions (driver in ./driver.ts): an in-memory
// database per connection; their SQL is DuckDB's.
import { defineEngine } from '../../core/engine.ts'
import { type ConnectionAuth, type DriverCapabilities, entraAuths } from '../../core/types.ts'

export const lakehouseDialects = ['iceberg', 'delta', 'unity', 'onelake', 'files'] as const
export type LakehouseDialect = (typeof lakehouseDialects)[number]

const lakehouse = (
  dialect: LakehouseDialect,
  label: string,
  auths: ConnectionAuth[],
  capabilities: Pick<DriverCapabilities, 'supportsSchemas' | 'supportsNetwork' | 'supportsDatabases'>,
) => defineEngine({ dialect, label, sql: 'duckdb', auths, capabilities: { ...capabilities, supportsCancel: true } })

export const iceberg = lakehouse('iceberg', 'Apache Iceberg (REST catalog)', ['oauth-client', 'token', 'none'], {
  supportsSchemas: true,
  supportsNetwork: true,
  supportsDatabases: false,
})
export const delta = lakehouse('delta', 'Delta Lake (folder)', [], {
  supportsSchemas: false,
  supportsNetwork: false,
  supportsDatabases: false,
})
// Databases are the catalogs of the metastore, attached on selection.
export const unity = lakehouse('unity', 'Databricks Unity Catalog', ['token'], {
  supportsSchemas: true,
  supportsNetwork: true,
  supportsDatabases: true,
})
// Databases are the lakehouses of the workspace.
export const onelake = lakehouse('onelake', 'Microsoft Fabric OneLake', entraAuths, {
  supportsSchemas: true,
  supportsNetwork: true,
  supportsDatabases: true,
})
// Data files and URLs as views of an in-memory DuckDB database.
export const files = lakehouse('files', 'Files (DuckDB)', ['none', 's3', 'gcs', 'token'], {
  supportsSchemas: true,
  supportsNetwork: false,
  supportsDatabases: false,
})
