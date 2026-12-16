// The engines Colwerk supports. A new engine is a folder next to this file with its manifest (index.ts), driver
// (driver.ts), and, unless it speaks an existing one, SQL dialect (dialect.ts), its runtime (runtime.ts) and editor
// support (editor.ts); it is listed here, in engines/drivers.ts (server only) and in engines/editor.ts (app only). The
// compiler points out a missing entry.
import type { DriverInfo } from '../core/types/index.ts'
import { clickhouse } from './clickhouse/index.ts'
import { duckdb } from './duckdb/index.ts'
import { hana } from './hana/index.ts'
import { delta, files, iceberg, lakehouseDialects, type LakehouseDialect, onelake, unity } from './lakehouse/index.ts'
import { mssql } from './mssql/index.ts'
import { mysql } from './mysql/index.ts'
import { oracle } from './oracle/index.ts'
import { postgres } from './postgres/index.ts'
import { sqlite } from './sqlite/index.ts'
import { clickhouseSql } from './clickhouse/dialect.ts'
import { duckdbSql } from './duckdb/dialect.ts'
import { hanaSql } from './hana/dialect.ts'
import { mssqlSql } from './mssql/dialect.ts'
import { mysqlSql } from './mysql/dialect.ts'
import { oracleSql } from './oracle/dialect.ts'
import { postgresSql } from './postgres/dialect.ts'
import { sqliteSql } from './sqlite/dialect.ts'

/** The SQL dialects; several engines can speak one (the lakehouses speak DuckDB's). */
export const sqlDialects = {
  postgres: postgresSql,
  mysql: mysqlSql,
  mssql: mssqlSql,
  duckdb: duckdbSql,
  sqlite: sqliteSql,
  clickhouse: clickhouseSql,
  oracle: oracleSql,
  hana: hanaSql,
}

export type SplitDialect = keyof typeof sqlDialects

const sqlIds = Object.keys(sqlDialects) as SplitDialect[]

/** Dialects whose plans are checked; embedded and columnar engines scan as their normal access path. */
export const planCheckDialects: SplitDialect[] = sqlIds.filter((d) => sqlDialects[d].planCheck)

/** The engines, in the order the connection dialog lists them. */
export const dialects = [
  'postgres',
  'mysql',
  'mssql',
  'duckdb',
  'sqlite',
  'clickhouse',
  'oracle',
  'hana',
  ...lakehouseDialects,
] as const

export type Dialect = (typeof dialects)[number]

export const engines: Record<Dialect, DriverInfo> = {
  postgres,
  mysql,
  mssql,
  duckdb,
  sqlite,
  clickhouse,
  oracle,
  hana,
  iceberg,
  delta,
  unity,
  onelake,
  files,
}

export { lakehouseDialects, type LakehouseDialect }

/** Formats read through DuckDB and its extensions (engines/lakehouse), including plain data files (`files`). */
export const isLakehouse = (dialect: Dialect): dialect is LakehouseDialect =>
  (lakehouseDialects as readonly string[]).includes(dialect)

const withCapability = (key: keyof DriverInfo['capabilities']) => dialects.filter((d) => engines[d].capabilities[key])

/** Engines whose DML a dry run can roll back reliably. */
export const dryRunDialects: Dialect[] = withCapability('supportsDryRun')
/** Engines whose results can be edited in the grid. */
export const editDialects: Dialect[] = withCapability('supportsEditing')
/** Engines whose schemas can be compared. */
export const schemaCompareDialects: Dialect[] = withCapability('supportsSchemaCompare')
/** Engines whose tables can be compared. */
export const dataCompareDialects: Dialect[] = withCapability('supportsDataCompare')

/** The SQL a connection of `dialect` speaks. */
export const sqlDialect = (dialect: Dialect): SplitDialect => engines[dialect].sql
