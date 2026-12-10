// SAP HANA: manifest of the engine (driver in ./driver.ts, SQL in ./dialect.ts).
import { defineEngine } from '../../core/engine/manifest.ts'

export const hana = defineEngine({
  dialect: 'hana',
  label: 'SAP HANA',
  sql: 'hana',
  defaultPort: 30015,
  auths: ['password'],
  capabilities: {
    supportsCancel: true,
    supportsSchemas: true,
    supportsNetwork: true,
    sessionActions: ['cancel', 'terminate'],
    supportsSsh: true,
    supportsImport: true,
  },
  // hdb: the client's connection is closed.
  connectionLost: ['EHDBCLOSE'],
  form: { target: 'server', database: { label: 'tenantDatabase', help: 'tenantDatabaseHelp' } },
})
