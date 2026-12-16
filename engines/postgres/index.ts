// PostgreSQL: manifest of the engine (driver in ./driver.ts, SQL in ./dialect.ts).
import { defineEngine } from '../../core/engine/manifest.ts'
import { entraAuths } from '../../core/types/index.ts'

export const postgres = defineEngine({
  dialect: 'postgres',
  label: 'PostgreSQL',
  sql: 'postgres',
  defaultPort: 5432,
  auths: ['password', ...entraAuths],
  capabilities: {
    supportsCancel: true,
    supportsSchemas: true,
    supportsNetwork: true,
    supportsDatabases: true,
    sessionActions: ['cancel', 'terminate'],
    supportsSsh: true,
    supportsDryRun: true,
    supportsEditing: true,
    supportsSchemaCompare: true,
    supportsDataCompare: true,
    supportsImport: true,
    schemaObjects: ['sequences', 'triggers', 'types', 'checks'],
  },
  // admin_shutdown, connection_failure, connection_does_not_exist
  connectionLost: ['57P01', '08006', '08003'],
  form: { target: 'server', options: ['socket', 'searchPath'] },
})
