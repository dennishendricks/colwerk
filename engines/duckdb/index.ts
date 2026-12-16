// DuckDB database files: manifest of the engine (driver in ./driver.ts, SQL in ./dialect.ts).
import { defineEngine } from '../../core/engine/manifest.ts'

export const duckdb = defineEngine({
  dialect: 'duckdb',
  label: 'DuckDB',
  sql: 'duckdb',
  auths: [],
  capabilities: {
    supportsCancel: true,
    supportsSchemas: true,
    locksDatabase: true,
    supportsDryRun: true,
    supportsEditing: true,
    supportsDataCompare: true,
    supportsImport: true,
    mcpSandbox: true,
    schemaObjects: ['sequences', 'types', 'checks'],
  },
  form: { target: 'file', options: ['v1Storage', 'mcpExternalAccess'] },
})
