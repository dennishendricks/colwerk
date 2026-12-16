// MySQL and MariaDB: manifest of the engine (driver in ./driver.ts, SQL in ./dialect.ts).
import { defineEngine } from '../../core/engine/manifest.ts'
import { entraAuths } from '../../core/types/index.ts'

export const mysql = defineEngine({
  dialect: 'mysql',
  label: 'MySQL / MariaDB',
  sql: 'mysql',
  defaultPort: 3306,
  auths: ['password', ...entraAuths],
  capabilities: {
    supportsCancel: true,
    supportsNetwork: true,
    supportsDatabases: true,
    sessionActions: ['cancel', 'terminate'],
    supportsSsh: true,
    supportsDryRun: true,
    supportsEditing: true,
    supportsSchemaCompare: true,
    supportsDataCompare: true,
    supportsImport: true,
    databasesAsSchemas: true,
    schemaObjects: ['sequences', 'triggers', 'checks'],
  },
  connectionLost: ['PROTOCOL_CONNECTION_LOST'],
  form: { target: 'server', options: ['socket'] },
})
