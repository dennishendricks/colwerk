// The bearer token of MCP clients: created once, kept in the OS keychain or a file next to the data
import { createHmac } from 'node:crypto'
import { join } from 'node:path'
import process from 'node:process'
import { defaultDataDir } from '../data/dir.ts'
import { keychain } from '../platform/keychain.ts'
import { secretSlot } from '../platform/secret-slot.ts'

// Used by the launcher, outside the server bundle: no imports beyond data-dir.ts, keychain.ts, secret-slot.ts,
// process.ts and child-env.ts.
//
// MCP clients authenticate with their own token (`Authorization: Bearer`), separate from the UI's
// per-launch session token. It is created on first start and kept, so a client configuration stays
// valid. Stored like the encryption key: in the OS keychain, otherwise (or with COLWERK_KEYCHAIN=off)
// in `mcp-token` (mode 0600) next to the data. COLWERK_MCP_TOKEN overrides both.

/** The MCP token; with `create`, a new one is stored when none exists yet. */
export async function mcpToken({ create = false, dir = defaultDataDir() } = {}): Promise<string | undefined> {
  if (process.env.COLWERK_MCP_TOKEN) return process.env.COLWERK_MCP_TOKEN
  const fresh = () =>
    Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('')
  const secrets = process.env.COLWERK_KEYCHAIN === 'off' ? null : keychain(dir, 'mcp')
  return secretSlot(secrets, join(dir, 'mcp-token'), create ? fresh : undefined)
}

/**
 * The server's answer to the stdio bridge's challenge (server/routes/mcp-proof.get.ts): shows that the server on
 * `port` knows the token without sending it. The port is part of it, so a program on a stale port cannot pass on
 * the answer of the real server.
 */
export function mcpProof(token: string, port: number, nonce: string): string {
  return createHmac('sha256', token).update(`colwerk-mcp-proof:${port}:${nonce}`).digest('hex')
}
