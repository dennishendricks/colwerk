// The engines as the server offers them: their manifests (engines/index.ts) and drivers (engines/drivers.ts).
import { dialects, engines } from '../../engines/index.ts'
import { driverEntries } from '../../engines/drivers.ts'
import { installDuckdb } from '../../engines/duckdb/install.ts'
import type { ConnectionConfig, Dialect, Driver, DriverInfo, DriverStatus } from '../types/index.ts'

export const drivers: DriverInfo[] = dialects.map((d) => engines[d])

const loaded = new Map<Dialect, Promise<Driver>>()

export function loadDriver(dialect: Dialect): Promise<Driver> {
  const entry = driverEntries[dialect]
  if (!entry) return Promise.reject(new Error(`Unknown dialect: ${dialect}`))
  let driver = loaded.get(dialect)
  if (!driver) {
    driver = entry.load()
    driver.catch(() => loaded.delete(dialect))
    loaded.set(dialect, driver)
  }
  return driver
}

/** Adds data files or URLs to a files connection as views (see engines/lakehouse/driver.ts). */
export async function addFileSources(config: ConnectionConfig, sources: string[]) {
  await installDuckdb()
  return (await import('../../engines/lakehouse/driver.ts')).addFileSources(config, sources)
}

export function driverStatus(): Promise<DriverStatus[]> {
  return Promise.all(
    drivers.map(async (d) => ({ ...d, installed: (await driverEntries[d.dialect].installed?.()) ?? true })),
  )
}

/** Downloads or unpacks what the engine's driver needs (DuckDB's native library, a lakehouse's extensions). */
export async function installDriver(dialect: Dialect): Promise<void> {
  await driverEntries[dialect]?.install?.()
}
