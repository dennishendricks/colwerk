// Oracle Database: manifest of the engine (driver in ./driver.ts, SQL in ./dialect.ts).
import { defineEngine } from '../../core/engine/manifest.ts'

export const oracle = defineEngine({
  dialect: 'oracle',
  label: 'Oracle',
  sql: 'oracle',
  defaultPort: 1521,
  auths: ['password'],
  capabilities: {
    supportsCancel: true,
    supportsSchemas: true,
    supportsNetwork: true,
    sessionActions: ['terminate'],
    supportsSsh: true,
    supportsImport: true,
    schemaObjects: ['sequences', 'triggers', 'checks'],
  },
  // node-oracledb thin: connection broken, connection closed, end-of-file on the communication channel.
  connectionLost: ['NJS-500', 'NJS-003', 'ORA-03113', 'ORA-03114', 'ORA-03135'],
  form: { target: 'server', database: { label: 'serviceName', help: 'serviceNameHelp' } },
})
