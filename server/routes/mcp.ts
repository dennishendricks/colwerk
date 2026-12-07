// The MCP endpoint (definitions in server/mcp): one JSON-RPC message per POST, answered as JSON; no SSE stream, so GET
// and DELETE are refused. MCP clients never start a Microsoft Entra browser login; they only get connections whose
// login is still valid. The stdio bridge names the client (launcher/mcp-bridge.ts) for the audit log.
import { withoutLogin } from '#core'
import { mcpServer } from '../mcp/index.ts'

// A JSON-RPC message is small; larger bodies, and bodies of unknown length, are refused before they are read.
const MAX_BODY_BYTES = 1_000_000

export default defineEventHandler(async (event) => {
  if (event.method !== 'POST') {
    setResponseHeader(event, 'allow', 'POST')
    throw createError({ statusCode: 405, message: 'Method not allowed' })
  }
  if (!(Number(getRequestHeader(event, 'content-length') ?? Infinity) <= MAX_BODY_BYTES)) {
    throw createError({ statusCode: 413, message: 'Request too large' })
  }
  const message = await readBody(event).catch(() => undefined)
  const client = getRequestHeader(event, 'x-colwerk-mcp-client')?.slice(0, 100) || 'unknown'
  const { version } = useRuntimeConfig().public
  const answer = await mcpRequest(client, () => withoutLogin(() => handleMcp({ ...mcpServer, version }, message)))
  if (!answer) {
    setResponseStatus(event, 202)
    return ''
  }
  return answer
})
