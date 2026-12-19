// Colwerk's own connection file: exported to share connections with a team, read again as an import source.
import { drivers } from '../../engine/registry.ts'
import type { ConnectionSummary } from '../store.ts'
import type { ConnectionConfig } from '../../types/index.ts'
import type { ImportResult } from './index.ts'

export const COLWERK_FORMAT = 'colwerk-connections'
export const COLWERK_VERSION = 1

export interface ColwerkExport {
  format: typeof COLWERK_FORMAT
  version: number
  connections: Omit<ConnectionConfig, 'id' | 'password' | 'sshSecret' | 'mcpPassword' | 'sshHostKey' | 'variables'>[]
}

/**
 * The connections without secrets and without what belongs to this machine: the id, the flags of stored secrets,
 * the SSH host key recorded on the first connect and the values of the query variables. References to password managers stay, they hold no secret.
 */
export function exportConnections(connections: ConnectionSummary[]): ColwerkExport {
  return {
    format: COLWERK_FORMAT,
    version: COLWERK_VERSION,
    connections: connections.map((c) => {
      const { id, hasPassword, hasSshSecret, hasMcpPassword, disconnected, sshHostKey, variables, ...rest } = c
      // A full ConnectionConfig passed in by mistake must not leak its secrets either.
      const { password, sshSecret, mcpPassword, ...config } = rest as typeof rest & Partial<ConnectionConfig>
      return config
    }),
  }
}

/**
 * Settings a shared file must not decide for this machine: the trusted SSH host key, skipping the TLS certificate
 * check, and the MCP login, access and masking.
 */
const untrusted = (key: string) => key === 'sshHostKey' || key === 'sslInsecure' || /^(mcp|mask|unmask)/.test(key)

/**
 * Parses an exported file (see exportConnections); connections of unknown engines are skipped, untrusted settings
 * are dropped with a note.
 */
export function parseColwerk(data: unknown): ImportResult {
  const file = data as Partial<ColwerkExport> | null
  if (file?.format !== COLWERK_FORMAT || !Array.isArray(file.connections)) {
    throw new Error('Not a Colwerk connection file')
  }
  if (typeof file.version !== 'number' || file.version > COLWERK_VERSION) {
    throw new Error(`Unsupported version ${String(file.version)}`)
  }
  const result: ImportResult = { candidates: [], skipped: [] }
  file.connections.forEach((c, i) => {
    const name = typeof c?.name === 'string' && c.name ? c.name : `#${i + 1}`
    if (!drivers.some((d) => d.dialect === c?.dialect)) {
      return void result.skipped.push({
        name,
        note: { key: 'unsupportedEngine', params: { engine: String(c?.dialect) } },
      })
    }
    const dropped = Object.keys(c).filter(untrusted)
    const config = Object.fromEntries(Object.entries(c).filter(([k]) => !untrusted(k))) as typeof c
    result.candidates.push({
      key: `connection-${i + 1}`,
      config: { ...config, name },
      notes: dropped.length ? [{ key: 'options', params: { options: dropped.join(', ') } }] : [],
    })
  })
  return result
}
