// MCP server (JSON-RPC over Streamable HTTP, stateless, JSON answers only): the definitions of server/mcp and the
// dispatch of one request to them.
import { z } from 'zod'

type Shape = z.ZodRawShape
type Args<S extends Shape> = z.infer<z.ZodObject<S>>

export interface ToolResult {
  content: { type: 'text'; text: string }[]
  structuredContent?: Record<string, unknown>
  isError?: boolean
}

export interface McpTool<S extends Shape = Shape> {
  name: string
  title?: string
  description: string
  inputSchema?: S
  outputSchema?: Shape
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean }
  // Method syntax: the definitions, each with its own input shape, are listed together in server/mcp/index.ts.
  handler(args: Args<S>): Promise<ToolResult | string> | ToolResult | string
}

export interface McpPrompt<S extends Shape = Shape> {
  name: string
  title?: string
  description: string
  inputSchema?: S
  handler(args: Args<S>): Promise<string> | string
}

export interface ResourceContents {
  contents: { uri: string; mimeType?: string; text: string }[]
}

export interface McpResource {
  name: string
  title?: string
  description: string
  /** A URI, or a URI template with `{variable}` placeholders (one path segment each). */
  uri: string
  handler: (uri: URL, variables: Record<string, string>) => Promise<ResourceContents>
}

export const defineMcpTool = <S extends Shape>(tool: McpTool<S>) => tool
export const defineMcpPrompt = <S extends Shape>(prompt: McpPrompt<S>) => prompt
export const defineMcpResource = (resource: McpResource) => resource

export interface McpServer {
  name: string
  version: string
  instructions: string
  tools: McpTool[]
  prompts: McpPrompt[]
  resources: McpResource[]
}

interface Request {
  jsonrpc: '2.0'
  id?: string | number | null
  method: string
  params?: Record<string, unknown>
}

const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']

class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message)
  }
}

const jsonSchema = (shape: Shape | undefined, io: 'input' | 'output') => z.toJSONSchema(z.object(shape ?? {}), { io })

function parseArgs<S extends Shape>(shape: S | undefined, args: unknown): Args<S> {
  const parsed = z.object(shape ?? {}).safeParse(args ?? {})
  if (!parsed.success) throw new RpcError(-32602, `Invalid arguments: ${z.prettifyError(parsed.error)}`)
  return parsed.data as Args<S>
}

/** Placeholders of a URI template and its regular expression; undefined for a plain URI. */
function template(uri: string) {
  const names = [...uri.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!)
  if (!names.length) return undefined
  const source = uri
    .split(/\{\w+\}/)
    .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('([^/]+)')
  return { names, pattern: new RegExp(`^${source}$`) }
}

function find<T extends { name: string }>(items: T[], name: unknown): T {
  const item = items.find((i) => i.name === name)
  if (!item) throw new RpcError(-32602, `Unknown name: ${String(name)}`)
  return item
}

/** The connection a tool call is recorded with in the audit log (compare-schemas: its source) and its SQL input. */
function auditOf(args: Record<string, unknown>) {
  const connectionId = args.connectionId ?? args.sourceConnectionId
  return {
    connectionId: typeof connectionId === 'string' ? connectionId : undefined,
    sql: typeof args.sql === 'string' ? args.sql : undefined,
  }
}

async function callTool(server: McpServer, params: Record<string, unknown>): Promise<ToolResult> {
  const tool = find(server.tools, params.name)
  try {
    const args = parseArgs(tool.inputSchema, params.arguments)
    const { connectionId, sql } = auditOf(args)
    // Every call is recorded in the audit log (server/utils/mcp.ts), also when it fails.
    const result = await audited(tool.name, connectionId, async () => tool.handler(args), sql)
    return typeof result === 'string' ? { content: [{ type: 'text', text: result }] } : result
  } catch (e) {
    return { content: [{ type: 'text', text: (e as Error).message }], isError: true }
  }
}

async function readResource(server: McpServer, uri: string): Promise<ResourceContents> {
  for (const resource of server.resources) {
    const t = template(resource.uri)
    if (!t) {
      if (resource.uri === uri)
        return audited(`resource:${resource.name}`, undefined, () => resource.handler(new URL(uri), {}))
      continue
    }
    const m = uri.match(t.pattern)
    if (m) {
      const variables = Object.fromEntries(t.names.map((n, i) => [n, m[i + 1]!]))
      return audited(`resource:${resource.name}`, variables.connectionId, () =>
        resource.handler(new URL(uri), variables),
      )
    }
  }
  throw new RpcError(-32002, `Resource not found: ${uri}`)
}

async function dispatch(server: McpServer, method: string, params: Record<string, unknown>): Promise<unknown> {
  switch (method) {
    case 'initialize': {
      const requested = String(params.protocolVersion)
      return {
        protocolVersion: PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0],
        capabilities: { tools: {}, prompts: {}, resources: {} },
        serverInfo: { name: server.name, version: server.version },
        instructions: server.instructions,
      }
    }
    case 'ping':
      return {}
    case 'tools/list':
      return {
        tools: server.tools.map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: jsonSchema(t.inputSchema, 'input'),
          outputSchema: t.outputSchema && jsonSchema(t.outputSchema, 'output'),
          annotations: t.annotations,
        })),
      }
    case 'tools/call':
      return callTool(server, params)
    case 'prompts/list':
      return {
        prompts: server.prompts.map((p) => {
          const schema = jsonSchema(p.inputSchema, 'input') as {
            properties?: Record<string, { description?: string }>
            required?: string[]
          }
          return {
            name: p.name,
            title: p.title,
            description: p.description,
            arguments: Object.entries(schema.properties ?? {}).map(([name, property]) => ({
              name,
              description: property.description,
              required: schema.required?.includes(name) ?? false,
            })),
          }
        }),
      }
    case 'prompts/get': {
      const prompt = find(server.prompts, params.name)
      const text = await prompt.handler(parseArgs(prompt.inputSchema, params.arguments))
      return { description: prompt.description, messages: [{ role: 'user', content: { type: 'text', text } }] }
    }
    case 'resources/list':
      return {
        resources: server.resources
          .filter((r) => !template(r.uri))
          .map((r) => ({ uri: r.uri, name: r.name, title: r.title, description: r.description })),
      }
    case 'resources/templates/list':
      return {
        resourceTemplates: server.resources
          .filter((r) => template(r.uri))
          .map((r) => ({ uriTemplate: r.uri, name: r.name, title: r.title, description: r.description })),
      }
    case 'resources/read':
      return readResource(server, String(params.uri))
    default:
      throw new RpcError(-32601, `Method not found: ${method}`)
  }
}

/** The answer to one JSON-RPC message; undefined for a notification or a response, which get none. */
export async function handleMcp(server: McpServer, message: unknown): Promise<object | undefined> {
  const request = message as Partial<Request>
  if (typeof request !== 'object' || request === null || request.jsonrpc !== '2.0' || !request.method) {
    if (request && typeof request === 'object' && 'id' in request && !('method' in request)) return undefined
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } }
  }
  if (request.id === undefined) return undefined
  try {
    return { jsonrpc: '2.0', id: request.id, result: await dispatch(server, request.method, request.params ?? {}) }
  } catch (e) {
    const code = e instanceof RpcError ? e.code : -32603
    return { jsonrpc: '2.0', id: request.id, error: { code, message: (e as Error).message } }
  }
}
