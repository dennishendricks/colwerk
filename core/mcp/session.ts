// Whether MCP clients get sessions of their own (own login or DuckDB sandbox) and the configuration they connect with
import { engines } from '../../engines/index.ts'
import { type ConnectionConfig, mcpLoginAuths } from '../types/index.ts'

// MCP clients may log in differently and, on engines with `mcpSandbox` (DuckDB, Delta, files), run sandboxed; their sessions then have a scope of their own in the workbench.
type McpSettings = Pick<ConnectionConfig, 'dialect' | 'auth' | 'mcpLogin' | 'mcpExternalAccess'>

const usesMcpLogin = (c: McpSettings) => !!c.mcpLogin && mcpLoginAuths.includes(c.auth ?? 'password')
const sandboxed = (c: McpSettings) => engines[c.dialect].capabilities.mcpSandbox && !c.mcpExternalAccess

/** Whether MCP sessions of the connection differ from the editor's (scope `mcp` in the workbench). */
export const ownMcpSessions = (c: McpSettings) => usesMcpLogin(c) || sandboxed(c)

/** The configuration MCP sessions connect with. */
export function mcpConfig(c: ConnectionConfig): ConnectionConfig {
  return {
    ...c,
    // Without the reference, the workbench would resolve the main login's secret into `password` (core/connections/secrets.ts).
    ...(usesMcpLogin(c) && { user: c.mcpUser, password: c.mcpPassword, passwordRef: undefined }),
    ...(sandboxed(c) && { mcpSandbox: true }),
    singleStatements: true,
  }
}
