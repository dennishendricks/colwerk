// Opens driver sessions for the workbench: secrets resolved on every connect, SSH tunnels shared per connection
import { loadDriver } from '../engine/registry.ts'
import { secrets } from '../connections/secrets.ts'
import { openTunnel, type Tunnel } from '../connections/ssh-tunnel.ts'
import type { ConnectionConfig, Session } from '../types/index.ts'
import { releasing } from './utils.ts'
import { engines } from '../../engines/index.ts'

export class Connector {
  // SSH tunnels by key (the connection), shared by its sessions and closed with the last one.
  private tunnels = new Map<string, { refs: number; tunnel: Promise<Tunnel> }>()

  /** `saveHostKey` records the host key of an SSH server on the first connect. */
  constructor(private saveHostKey: (connectionId: string, fingerprint: string) => Promise<void>) {}

  /** Opens the session, through the connection's SSH tunnel if it has one. */
  async connect(config: ConnectionConfig, tunnelKey: string, saveHostKey: boolean): Promise<Session> {
    // Secrets from password managers are read on every connect and only kept in this copy (core/connections/secrets.ts).
    config = await secrets.resolveConfig(config)
    const driver = await loadDriver(config.dialect)
    if (!config.ssh) return driver.connect(config)
    const { tunnel, release } = await this.acquireTunnel(tunnelKey, config, saveHostKey)
    try {
      const session = await driver.connect({
        ...config,
        host: '127.0.0.1',
        port: tunnel.port,
        // The server certificate is still issued for the original host name.
        sslServerName: config.sslServerName ?? config.host,
      })
      return releasing(session, release)
    } catch (e) {
      release()
      // A refused forward only shows up in the driver as a reset connection.
      throw tunnel.forwardError ?? e
    }
  }

  private async acquireTunnel(key: string, config: ConnectionConfig, saveHostKey: boolean) {
    let entry = this.tunnels.get(key)
    if (!entry) {
      const target = {
        host: config.host ?? 'localhost',
        port:
          config.port ??
          ((config.ssl && engines[config.dialect].defaultTlsPort) || engines[config.dialect].defaultPort!),
      }
      const created: { refs: number; tunnel: Promise<Tunnel> } = {
        refs: 0,
        tunnel: openTunnel(
          config,
          target,
          (fingerprint) => saveHostKey && void this.saveHostKey(key, fingerprint).catch(() => {}),
          () => this.tunnels.get(key) === created && this.tunnels.delete(key),
        ),
      }
      entry = created
      this.tunnels.set(key, created)
      created.tunnel.catch(() => this.tunnels.get(key) === created && this.tunnels.delete(key))
    }
    const used = entry
    used.refs++
    let released = false
    const release = () => {
      if (released) return
      released = true
      if (--used.refs > 0) return
      if (this.tunnels.get(key) === used) this.tunnels.delete(key)
      used.tunnel.then(
        (t) => t.close(),
        () => {},
      )
    }
    try {
      return { tunnel: await used.tunnel, release }
    } catch (e) {
      release()
      throw e
    }
  }
}
