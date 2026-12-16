// SQL Server and Azure SQL: manifest of the engine (driver in ./driver.ts, SQL in ./dialect.ts).
import { defineEngine } from '../../core/engine/manifest.ts'
import { entraAuths } from '../../core/types/index.ts'

export const mssql = defineEngine({
  dialect: 'mssql',
  label: 'SQL Server',
  sql: 'mssql',
  defaultPort: 1433,
  auths: ['password', 'windows', ...entraAuths],
  capabilities: {
    supportsCancel: true,
    supportsSchemas: true,
    supportsNetwork: true,
    supportsDatabases: true,
    sessionActions: ['terminate'],
    supportsSsh: true,
    supportsDryRun: true,
    supportsEditing: true,
    supportsSchemaCompare: true,
    supportsDataCompare: true,
    supportsImport: true,
    schemaObjects: ['sequences', 'triggers', 'types', 'checks'],
  },
  // tedious: socket error, connection closed
  connectionLost: ['ESOCKET', 'ECONNCLOSED'],
  form: {
    target: 'server',
    options: [
      'instanceName',
      'connectRetries',
      'language',
      'dateFormat',
      'readOnlyIntent',
      'multiSubnetFailover',
      'sslServerName',
      'sslStrict',
    ],
    entraUserFromToken: true,
  },
})
