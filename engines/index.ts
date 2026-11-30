// The engines Colwerk supports. A new engine is a folder next to this file and one entry in each list here (and in
// engines/drivers.ts and engines/editor.ts); the compiler points out a missing one.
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
