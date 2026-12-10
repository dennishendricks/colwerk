// SSH tunnel to a database: forwards a local port through the SSH server, after checking its host key
import { createHash, createHmac } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:net'
import { homedir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { Client } from 'ssh2'
import { AppError, type ConnectionConfig } from '../types/index.ts'

export interface Tunnel {
  /** Local port on 127.0.0.1 that is forwarded to the target. */
  port: number
  /** Why the last forward to the target failed (e.g. the target refused), to explain the driver's reset connection. */
  forwardError?: AppError
  close(): Promise<void>
}

/** OpenSSH's notation of a host key: `SHA256:` and the unpadded base64 of the key's SHA-256. */
export const hostKeyFingerprint = (key: Buffer) =>
  `SHA256:${createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`

/**
 * What the text of an OpenSSH `known_hosts` file says about `key` of the host: `known` if a line lists it, `changed`
 * if a line lists another key of the same type or marks it `@revoked`, otherwise undefined. Plain and hashed host
 * names, `*`/`?` patterns and `!` negations; `@cert-authority` lines are ignored.
 */
export function knownHostKey(
  knownHosts: string,
  host: string,
  port: number,
  key: Buffer,
): 'known' | 'changed' | undefined {
  const name = port === 22 ? host : `[${host}]:${port}`
  const matches = (pattern: string) => {
    if (pattern.startsWith('|1|')) {
      const [salt, hash] = pattern.slice(3).split('|')
      return (
        createHmac('sha1', Buffer.from(salt ?? '', 'base64'))
          .update(name)
          .digest('base64') === hash
      )
    }
    const glob = pattern
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.')
    return new RegExp(`^${glob}$`, 'i').test(name)
  }
  // The key type is the first string of the key blob (length-prefixed).
  const type = key.length >= 4 ? key.subarray(4, 4 + key.readUInt32BE(0)).toString() : ''
  let result: 'known' | 'changed' | undefined
  for (const line of knownHosts.split('\n')) {
    const fields = line.trim().split(/\s+/)
    const marker = fields[0]?.startsWith('@') ? fields.shift() : undefined
    const [hosts, keyType, blob] = fields
    if (!hosts || !blob || hosts.startsWith('#') || marker === '@cert-authority') continue
    const patterns = hosts.split(',')
    if (patterns.some((p) => p.startsWith('!') && matches(p.slice(1)))) continue
    if (!patterns.some((p) => !p.startsWith('!') && matches(p))) continue
    const same = Buffer.from(blob, 'base64').equals(key)
    if (marker === '@revoked') {
      if (same) return 'changed'
    } else if (same) result = 'known'
    else if (keyType === type && !result) result = 'changed'
  }
  return result
}

// Host keys of SSH servers refused as unknown (`host:port` → fingerprint), waiting for the user's confirmation, and
// the confirmed ones, until Colwerk quits; the connection records the key on its first login.
const pending = new Map<string, string>()
const confirmed = new Map<string, string>()

/**
 * Trusts the host key of an SSH server that the user confirmed (see the error `sshHostKeyUnknown`). Only the key a
 * connect was refused with can be trusted; false if there is no such key.
 */
export function trustHostKey(host: string, port: number, fingerprint: string): boolean {
  const key = `${host}:${port}`
  if (pending.get(key) !== fingerprint) return false
  pending.delete(key)
  confirmed.set(key, fingerprint)
  return true
}

function sshError(e: unknown, c: ConnectionConfig): AppError {
  if (e instanceof AppError) return e
  const err = e as { message?: string; level?: string; code?: string }
  const detail = err.message ?? String(e)
  if (err.level === 'client-authentication') {
    return new AppError('sshAuthFailed', `SSH login failed: ${detail}`, { params: { detail } })
  }
  return new AppError('sshUnreachable', `SSH server ${c.sshHost}:${c.sshPort ?? 22} not reachable: ${detail}`, {
    code: err.code,
    params: { host: c.sshHost ?? '', port: c.sshPort ?? 22, detail },
  })
}

/**
 * Opens an SSH connection to `c.sshHost` and forwards a local port on 127.0.0.1 to `target`. The host key must be
 * `c.sshHostKey`; without one it must be in `~/.ssh/known_hosts` or confirmed by the user (trustHostKey), otherwise
 * the connect fails with `sshHostKeyUnknown` before the login, so no password is sent. A key accepted without
 * `c.sshHostKey` is passed to `onNewHostKey` once the login succeeded. `onClose` is called when the SSH connection
 * ends by itself.
 */
export async function openTunnel(
  c: ConnectionConfig,
  target: { host: string; port: number },
  onNewHostKey: (fingerprint: string) => void,
  onClose: () => void,
): Promise<Tunnel> {
  // On Windows the OpenSSH agent's pipe; Pageant is not tried.
  const agent =
    c.sshAuth === 'agent'
      ? (process.env.SSH_AUTH_SOCK ?? (process.platform === 'win32' ? '\\\\.\\pipe\\openssh-ssh-agent' : undefined))
      : undefined
  if (c.sshAuth === 'agent' && !agent) {
    throw new AppError('sshNoAgent', 'No SSH agent found: SSH_AUTH_SOCK is not set.')
  }
  let privateKey: string | undefined
  if (c.sshAuth === 'key') {
    try {
      privateKey = await readFile(c.sshKeyFile ?? '', 'utf8')
    } catch (e) {
      throw new AppError('sshKeyUnreadable', `SSH key not readable: ${(e as Error).message}`, {
        params: { detail: (e as Error).message },
      })
    }
  }

  const host = c.sshHost ?? ''
  const port = c.sshPort ?? 22
  const knownHosts = c.sshHostKey ? '' : await readFile(join(homedir(), '.ssh', 'known_hosts'), 'utf8').catch(() => '')

  const client = new Client()
  let fingerprint = ''
  let refused: AppError | undefined
  let up = false
  const ready = new Promise<void>((resolve, reject) => {
    client.on('ready', resolve)
    client.on('error', reject)
    client.on('close', () => reject(new Error('Connection closed')))
  })
  client.on('keyboard-interactive', (_name, _instructions, _lang, prompts, finish) =>
    finish(prompts.map(() => c.sshSecret ?? '')),
  )
  client.connect({
    host,
    port,
    username: c.sshUser,
    password: c.sshAuth === 'password' ? c.sshSecret : undefined,
    // Some servers ask for the password through keyboard-interactive only (PAM).
    tryKeyboard: c.sshAuth === 'password',
    privateKey,
    passphrase: c.sshAuth === 'key' ? c.sshSecret : undefined,
    agent,
    readyTimeout: 10_000,
    keepaliveInterval: 30_000,
    // Called during the key exchange, before the login.
    hostVerifier: (key: Buffer) => {
      fingerprint = hostKeyFingerprint(key)
      if (c.sshHostKey) {
        if (c.sshHostKey === fingerprint) return true
        refused = new AppError('sshHostKeyChanged', `The SSH host key changed (now ${fingerprint}).`, {
          params: { fingerprint, expected: c.sshHostKey },
        })
        return false
      }
      const known = knownHostKey(knownHosts, host, port, key)
      if (known === 'known' || (!known && confirmed.get(`${host}:${port}`) === fingerprint)) return true
      if (known === 'changed') {
        refused = new AppError(
          'sshKnownHostKeyChanged',
          `The SSH host key of ${host}:${port} does not match ~/.ssh/known_hosts (now ${fingerprint}).`,
          { params: { host, port, fingerprint } },
        )
        return false
      }
      pending.set(`${host}:${port}`, fingerprint)
      refused = new AppError('sshHostKeyUnknown', `Unknown SSH host key ${fingerprint} of ${host}:${port}.`, {
        params: { host, port, fingerprint },
      })
      return false
    },
  })
  try {
    await ready
  } catch (e) {
    client.destroy()
    throw refused ?? sshError(e, c)
  }
  up = true

  const sockets = new Set<{ destroy(): void }>()
  const server: Server = createServer((socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.on('error', () => {})
    client.forwardOut('127.0.0.1', socket.remotePort ?? 0, target.host, target.port, (err, channel) => {
      if (err) {
        tunnel.forwardError = new AppError(
          'sshForwardRefused',
          `The SSH server could not connect to ${target.host}:${target.port}: ${err.message}`,
          { params: { host: target.host, port: target.port, detail: err.message } },
        )
        return socket.destroy()
      }
      tunnel.forwardError = undefined
      channel.on('error', () => socket.destroy())
      socket.on('close', () => channel.destroy())
      socket.pipe(channel).pipe(socket)
    })
  })
  const tunnel: Tunnel = {
    port: 0,
    close: async () => {
      up = false
      for (const s of sockets) s.destroy()
      client.end()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
  // A dropped SSH connection ends the tunnel; the workbench opens a new one on the next session.
  client.on('close', () => {
    if (!up) return
    up = false
    for (const s of sockets) s.destroy()
    server.close()
    onClose()
  })
  client.on('error', () => {})
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
  } catch (e) {
    up = false
    client.end()
    throw e
  }
  tunnel.port = (server.address() as { port: number }).port
  if (!c.sshHostKey) onNewHostKey(fingerprint)
  return tunnel
}
