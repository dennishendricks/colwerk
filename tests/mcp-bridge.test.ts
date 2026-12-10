// The stdio bridge (launcher/mcp-bridge.ts) sends the MCP token only to a server that proves it knows the token
import { afterAll, beforeAll, test } from 'bun:test'
import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { assert, assertEquals } from './assert.ts'
import { mcpProof } from '../core/mcp/token.ts'
import { tempDir } from './helpers.ts'

const token = 'd'.repeat(64)
let dataDir: string

beforeAll(async () => {
  dataDir = await tempDir()
})

afterAll(() => rm(dataDir, { recursive: true, force: true }))

/** Runs the bridge with `instance.json` naming a server that answers with `fetch`; resolves with its reply. */
async function bridge(
  fetch: (req: Request, port: number) => Response,
): Promise<{ reply: Record<string, unknown>; auth: string[] }> {
  const auth: string[] = []
  const server: Bun.Server<undefined> = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (req): Response => {
      auth.push(req.headers.get('authorization') ?? '')
      return fetch(req, server.port!)
    },
  })
  try {
    await writeFile(join(dataDir, 'instance.json'), JSON.stringify({ port: server.port }))
    const child = Bun.spawn([process.execPath, 'launcher/main.ts', 'mcp'], {
      env: { ...process.env, COLWERK_DATA_DIR: dataDir, COLWERK_MCP_TOKEN: token },
      stdin: 'pipe',
      stdout: 'pipe',
    })
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' })}\n`)
    child.stdin.end()
    const reply = JSON.parse(await new Response(child.stdout).text())
    await child.exited
    return { reply, auth }
  } finally {
    server.stop(true)
  }
}

test('a stale instance.json naming another program: the bridge sends no token', async () => {
  const { reply, auth } = await bridge(() => Response.json({ proof: 'x' }))
  assert(reply.error, JSON.stringify(reply))
  assert(auth.length > 0 && auth.every((a) => a === ''), JSON.stringify(auth))
})

test('a server that answers the challenge gets the token', async () => {
  const { reply, auth } = await bridge((req, port) => {
    const url = new URL(req.url)
    if (url.pathname === '/mcp-proof')
      return Response.json({ proof: mcpProof(token, port, url.searchParams.get('nonce')!) })
    return Response.json({ jsonrpc: '2.0', id: 1, result: {} })
  })
  assertEquals(reply, { jsonrpc: '2.0', id: 1, result: {} })
  assertEquals(auth, ['', `Bearer ${token}`])
})

test('the proof depends on the port, so another server cannot pass it on', () => {
  assert(mcpProof(token, 1000, 'a'.repeat(64)) !== mcpProof(token, 1001, 'a'.repeat(64)))
})
