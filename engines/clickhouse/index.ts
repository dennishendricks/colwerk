// ClickHouse: manifest of the engine (driver in ./driver.ts, SQL in ./dialect.ts).
import { defineEngine } from '../../core/engine/manifest.ts'

export const clickhouse = defineEngine({
  dialect: 'clickhouse',
  label: 'ClickHouse',
  sql: 'clickhouse',
  // The HTTP interface; HTTPS listens on 8443.
  defaultPort: 8123,
  defaultTlsPort: 8443,
  auths: ['password'],
  capabilities: {
    supportsCancel: true,
    supportsNetwork: true,
    supportsDatabases: true,
    sessionActions: ['cancel'],
    supportsSsh: true,
    supportsImport: true,
    readOnlySession: true,
  },
  form: { target: 'server' },
})
