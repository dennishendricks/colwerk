// Server only: how the driver of each engine is loaded and, where it needs a download first, installed, and the
// runtime of each SQL dialect (engines/<name>/runtime.ts). Drivers are imported on first use, so that e.g. DuckDB's
// native library is only loaded when needed; the app never imports this file, so no driver or runtime ends up in its
// bundle.
import type { DialectRuntime } from '../core/engine/runtime.ts'
import type { Driver } from '../core/types/index.ts'
import { clickhouseRuntime } from './clickhouse/runtime.ts'
import { duckdbInstalled, installDuckdb } from './duckdb/install.ts'
import { duckdbRuntime } from './duckdb/runtime.ts'
import { hanaRuntime } from './hana/runtime.ts'
import type { Dialect, SplitDialect } from './index.ts'
import type { LakehouseDialect } from './lakehouse/index.ts'
import { mssqlRuntime } from './mssql/runtime.ts'
import { mysqlRuntime } from './mysql/runtime.ts'
import { oracleRuntime } from './oracle/runtime.ts'
import { postgresRuntime } from './postgres/runtime.ts'
import { sqliteRuntime } from './sqlite/runtime.ts'

export interface DriverEntry {
  load(): Promise<Driver>
  /** False while something has to be downloaded first (the DuckDB extensions of a lakehouse); undefined: true. */
  installed?(): Promise<boolean>
  /** Downloads or unpacks what the driver needs; concurrent calls share the work. */
  install?(): Promise<void>
}

export const driverEntries: Record<Dialect, DriverEntry> = {
  postgres: { load: () => import('./postgres/driver.ts').then((m) => m.postgresDriver) },
  mysql: { load: () => import('./mysql/driver.ts').then((m) => m.mysqlDriver) },
  mssql: { load: () => import('./mssql/driver.ts').then((m) => m.mssqlDriver) },
  duckdb: {
    load: () =>
      installDuckdb()
        .then(() => import('./duckdb/driver.ts'))
        .then((m) => m.duckdbDriver),
    install: installDuckdb,
  },
  sqlite: { load: () => import('./sqlite/driver.ts').then((m) => m.sqliteDriver) },
  clickhouse: { load: () => import('./clickhouse/driver.ts').then((m) => m.clickhouseDriver) },
  oracle: { load: () => import('./oracle/driver.ts').then((m) => m.oracleDriver) },
  hana: { load: () => import('./hana/driver.ts').then((m) => m.hanaDriver) },
  iceberg: lakehouse('iceberg'),
  delta: lakehouse('delta'),
  unity: lakehouse('unity'),
  onelake: lakehouse('onelake'),
  files: lakehouse('files'),
}

/** Explain, statistics, plan check and dry run checks of each SQL dialect, in an open session. */
export const dialectRuntimes: Record<SplitDialect, DialectRuntime> = {
  postgres: postgresRuntime,
  mysql: mysqlRuntime,
  mssql: mssqlRuntime,
  duckdb: duckdbRuntime,
  sqlite: sqliteRuntime,
  clickhouse: clickhouseRuntime,
  oracle: oracleRuntime,
  hana: hanaRuntime,
}

const installingExtensions = new Map<LakehouseDialect, Promise<void>>()

// Lakehouses run on DuckDB with the extensions of their format, downloaded on first use.
function lakehouse(dialect: LakehouseDialect): DriverEntry {
  const module = () => installDuckdb().then(() => import('./lakehouse/driver.ts'))
  return {
    load: () => module().then((m) => m.lakehouseDriver(dialect)),
    async installed() {
      // Installed extensions can only be looked up once DuckDB's library is unpacked.
      const m = await import('./lakehouse/driver.ts')
      if (!m.EXTENSIONS[dialect].length) return true
      return (
        (await duckdbInstalled()) &&
        !installingExtensions.has(dialect) &&
        !(await m.missingExtensions(dialect).catch(() => [dialect])).length
      )
    },
    async install() {
      await installDuckdb()
      let done = installingExtensions.get(dialect)
      if (!done) {
        done = module()
          .then((m) => m.installExtensions(dialect))
          .finally(() => installingExtensions.delete(dialect))
        installingExtensions.set(dialect, done)
      }
      await done
    },
  }
}
