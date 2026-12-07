// GET /mcp-proof?nonce=…: the HMAC of the stdio bridge's nonce with the MCP token and this server's port, so the
// bridge (launcher/mcp-bridge.ts) knows it talks to Colwerk before it sends the token. Needs no token itself.
import process from 'node:process'
import { mcpProof } from '#core'

export default defineEventHandler((event) => {
  const { nonce } = getQuery(event)
  if (typeof nonce !== 'string' || !/^[0-9a-f]{64}$/.test(nonce)) {
    throw createError({ statusCode: 400, message: 'Invalid nonce' })
  }
  // Both are set by the launcher (or scripts/dev.ts); the token only once it is read from the keychain.
  const token = process.env.COLWERK_MCP_TOKEN
  const port = Number(process.env.COLWERK_PORT)
  if (!token || !port) throw createError({ statusCode: 503, message: 'MCP not available' })
  return { proof: mcpProof(token, port, nonce) }
})
