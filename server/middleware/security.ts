// Request checks: local Host and same Origin, the session token and the body size for /api, the MCP token for /mcp
import { Buffer } from 'node:buffer'
import { timingSafeEqual } from 'node:crypto'
import process from 'node:process'
import { API_BODY_BYTES } from '#core'

const LOCAL_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '[::1]'])

function tokenMatches(given: string | undefined, expected: string | undefined): boolean {
  if (!expected || !given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export default defineEventHandler((event) => {
  // Host check defeats DNS rebinding; Origin check rejects cross-site requests from other pages.
  const host = getRequestHeader(event, 'host') ?? ''
  if (!LOCAL_HOSTNAMES.has(host.replace(/:\d+$/, ''))) {
    throw createError({ statusCode: 403, message: 'Forbidden host' })
  }
  const origin = getRequestHeader(event, 'origin')
  if (origin && origin !== `http://${host}`) {
    throw createError({ statusCode: 403, message: 'Forbidden origin' })
  }
  // Static assets carry no data; every API call needs the per-launch session token, every MCP call
  // the MCP token (core/mcp/token.ts), set by the launcher once it is read from the keychain.
  if (
    event.path.startsWith('/api/') &&
    !tokenMatches(getRequestHeader(event, 'x-colwerk-token'), process.env.COLWERK_TOKEN)
  ) {
    throw createError({ statusCode: 401, message: 'Missing or invalid session token' })
  }
  // Generous for the shown rows of an export, but a body of unknown length is refused before it is read.
  if (
    event.path.startsWith('/api/') &&
    getRequestHeader(event, 'transfer-encoding') !== undefined &&
    getRequestHeader(event, 'content-length') === undefined
  ) {
    throw createError({ statusCode: 411, message: 'Length required' })
  }
  if (event.path.startsWith('/api/') && Number(getRequestHeader(event, 'content-length') ?? 0) > API_BODY_BYTES) {
    throw createError({ statusCode: 413, message: 'Request too large' })
  }
  const bearer = getRequestHeader(event, 'authorization')?.match(/^Bearer (.+)$/i)?.[1]
  if (/^\/mcp(\/|\?|$)/.test(event.path) && !tokenMatches(bearer, process.env.COLWERK_MCP_TOKEN)) {
    throw createError({ statusCode: 401, message: 'Missing or invalid MCP token' })
  }
})
