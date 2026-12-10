// Lakehouse formats and data files, read through DuckDB and its extensions (driver in ./driver.ts): an in-memory
// database per connection; their SQL is DuckDB's.
import { defineEngine } from '../../core/engine/manifest.ts'
import {
  type ConnectionAuth,
  type ConnectionForm,
  type DriverCapabilities,
  entraAuths,
} from '../../core/types/index.ts'

export const lakehouseDialects = ['iceberg', 'delta', 'unity', 'onelake', 'files'] as const
export type LakehouseDialect = (typeof lakehouseDialects)[number]

const lakehouse = (
  dialect: LakehouseDialect,
  label: string,
  auths: ConnectionAuth[],
  capabilities: Pick<DriverCapabilities, 'supportsSchemas' | 'supportsNetwork' | 'supportsDatabases'> &
    Partial<Pick<DriverCapabilities, 'saveToDuckdb' | 'mcpSandbox'>>,
  form: ConnectionForm,
) =>
  defineEngine({
    dialect,
    label,
    sql: 'duckdb',
    auths,
    capabilities: { ...capabilities, supportsCancel: true },
    form: { ...form, readOnlyHelp: 'lakehouse' },
  })

export const iceberg = lakehouse(
  'iceberg',
  'Apache Iceberg (REST catalog)',
  ['oauth-client', 'token', 'none'],
  { supportsSchemas: true, supportsNetwork: true, supportsDatabases: false },
  {
    target: 'catalog',
    host: { label: 'catalogUrl', help: 'catalogUrlHelp', placeholder: 'https://catalog.example.com/api/catalog' },
    database: { label: 'warehouse', help: 'warehouseHelp' },
  },
)
export const delta = lakehouse(
  'delta',
  'Delta Lake (folder)',
  [],
  { supportsSchemas: false, supportsNetwork: false, supportsDatabases: false, mcpSandbox: true },
  { target: 'folder', options: ['mcpExternalAccess'] },
)
// Databases are the catalogs of the metastore, attached on selection.
export const unity = lakehouse(
  'unity',
  'Databricks Unity Catalog',
  ['token'],
  { supportsSchemas: true, supportsNetwork: true, supportsDatabases: true },
  {
    target: 'catalog',
    host: { label: 'workspaceUrl', placeholder: 'https://adb-1234567890123456.7.azuredatabricks.net' },
    database: { label: 'catalog', help: 'catalogHelp' },
    options: ['region'],
  },
)
// Databases are the lakehouses of the workspace.
export const onelake = lakehouse(
  'onelake',
  'Microsoft Fabric OneLake',
  entraAuths,
  { supportsSchemas: true, supportsNetwork: true, supportsDatabases: true },
  {
    target: 'catalog',
    host: { label: 'workspace', help: 'workspaceHelp' },
    database: { label: 'lakehouse', help: 'lakehouseHelp' },
  },
)
// Data files and URLs as views of an in-memory DuckDB database.
export const files = lakehouse(
  'files',
  'Files (DuckDB)',
  ['none', 's3', 'gcs', 'token'],
  { supportsSchemas: true, supportsNetwork: false, supportsDatabases: false, saveToDuckdb: true, mcpSandbox: true },
  { target: 'sources', options: ['region', 'mcpExternalAccess'] },
)
