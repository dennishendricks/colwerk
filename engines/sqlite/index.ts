// SQLite database files: manifest of the engine (driver in ./driver.ts, SQL in ./dialect.ts).
import { defineEngine } from '../../core/engine/manifest.ts'

export const sqlite = defineEngine({
  dialect: 'sqlite',
  label: 'SQLite',
  sql: 'sqlite',
  auths: [],
  capabilities: {
    supportsCancel: true,
    supportsSchemas: true,
    supportsDryRun: true,
    supportsEditing: true,
    supportsDataCompare: true,
    supportsImport: true,
    schemaObjects: ['triggers'],
  },
  form: { target: 'file' },
})
