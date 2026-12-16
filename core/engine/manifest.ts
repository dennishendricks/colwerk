// Helper for the engine manifests (engines/<name>/index.ts): capabilities default to off. Imports nothing but types,
// so the engines can import it without a cycle.
import type { DriverCapabilities, DriverInfo } from '../types/index.ts'

const NONE: DriverCapabilities = {
  supportsCancel: false,
  supportsSchemas: false,
  supportsNetwork: false,
  supportsDatabases: false,
  locksDatabase: false,
  sessionActions: [],
  supportsSsh: false,
  supportsDryRun: false,
  supportsEditing: false,
  supportsSchemaCompare: false,
  supportsDataCompare: false,
  supportsImport: false,
  saveToDuckdb: false,
  databasesAsSchemas: false,
  mcpSandbox: false,
  readOnlySession: false,
  schemaObjects: [],
}

export const defineEngine = (
  engine: Omit<DriverInfo, 'capabilities'> & { capabilities: Partial<DriverCapabilities> },
): DriverInfo => ({ ...engine, capabilities: { ...NONE, ...engine.capabilities } })
