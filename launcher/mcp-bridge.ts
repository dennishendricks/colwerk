// `colwerk mcp`: MCP server on stdio for clients that start a command. Forwards every JSON-RPC message
// to the running app's `/mcp` endpoint (stateless, so each message stands alone) and writes the replies
// to stdout. The port is looked up per message, so the app may be started or restarted later.
import { Buffer } from 'node:buffer'
import { timingSafeEqual } from 'node:crypto'
import process from 'node:process'
import { mcpProof, mcpToken } from '../core/mcp/token.ts'
import { createToken, readInstance } from './common.ts'

const NOT_RUNNING = 'Colwerk is not running. Start the app and try again.'

const send = (message: unknown) =>
  new Promise<void>((resolve) => process.stdout.write(`${JSON.stringify(message)}\n`, () => resolve()))

// Read from the keychain once, and again after any failure (e.g. the token was replaced).
let token: Promise<string | undefined> | undefined

/**
 * Asks the server on `port` to prove that it knows the token (server/routes/mcp-proof.get.ts) before it gets the
 * token: a stale `instance.json` may name a port that another program listens on now. Per message, since the
 * app may quit and its port be taken between two messages.
 */
async function verify(port: number, token: string): Promise<void> {
  const nonce = createToken()
  const res = await fetch(`http://127.0.0.1:${port}/mcp-proof?nonce=${nonce}`).catch(() => {
    throw new Error(NOT_RUNNING)
  })
  const { proof } = (await res.json().catch(() => ({}))) as { proof?: unknown }
  const given = Buffer.from(typeof proof === 'string' ? proof : '')
  const expected = Buffer.from(mcpProof(token, port, nonce))
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new Error(NOT_RUNNING)
}

// Name and version of the MCP client from its `initialize` request, sent along for the audit log.
let client: string | undefined

async function forward(line: string): Promise<void> {
  let message: { id?: string | number; method?: string; params?: { clientInfo?: { name?: string; version?: string } } }
  try {
    message = JSON.parse(line)
  } catch {
    return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
  }
  if (message.method === 'initialize') {
    const info = message.params?.clientInfo
    client =
      [info?.name, info?.version]
        .filter(Boolean)
        .join(' ')
        .replace(/[^\x20-\x7e]/g, '')
        .slice(0, 100) || undefined
  }
  try {
    const instance = readInstance()
    const current = await (token ??= mcpToken())
    if (!instance?.port || !current) throw new Error(NOT_RUNNING)
    await verify(instance.port, current)
    const res = await fetch(`http://127.0.0.1:${instance.port}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: `Bearer ${current}`,
        ...(client && { 'x-colwerk-mcp-client': client }),
      },
      body: line,
    }).catch(() => {
      throw new Error(NOT_RUNNING)
    })
    const body = await res.text()
    if (!res.ok) throw new Error(`Colwerk answered ${res.status}: ${body}`)
    // Notifications get 202 without body; replies come as JSON or as server-sent events.
    if (!body) return
    if (!res.headers.get('content-type')?.includes('text/event-stream')) return await send(JSON.parse(body))
    for (const data of body.split('\n').filter((l) => l.startsWith('data:'))) await send(JSON.parse(data.slice(5)))
  } catch (e) {
    token = undefined
    if (message.id !== undefined) {
      await send({ jsonrpc: '2.0', id: message.id, error: { code: -32000, message: (e as Error).message } })
    }
  }
}

export async function runBridge(): Promise<void> {
  const pending = new Set<Promise<void>>()
  let buffer = ''
  // Concurrently, so a long query does not hold up other requests; each reply is one `write`.
  for await (const chunk of process.stdin.setEncoding('utf8')) {
    const lines = (buffer + chunk).split('\n')
    buffer = lines.pop()!
    for (const line of lines.filter((l) => l.trim())) {
      const p = forward(line).catch(() => {})
      pending.add(p)
      p.finally(() => pending.delete(p))
    }
  }
  await Promise.all(pending)
}
