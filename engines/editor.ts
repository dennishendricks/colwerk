// App only: the editor support of each SQL dialect (engines/<name>/editor.ts): CodeMirror's dialect for syntax
// highlighting, sql-formatter's language and the built-in functions for completion. The server never imports this
// file, so the editor libraries stay out of its bundle.
import type { SQLDialect } from '@codemirror/lang-sql'
import type { SqlLanguage } from 'sql-formatter'
import { clickhouseEditor } from './clickhouse/editor.ts'
import { duckdbEditor } from './duckdb/editor.ts'
import { hanaEditor } from './hana/editor.ts'
import type { SplitDialect } from './index.ts'
import { mssqlEditor } from './mssql/editor.ts'
import { mysqlEditor } from './mysql/editor.ts'
import { oracleEditor } from './oracle/editor.ts'
import { postgresEditor } from './postgres/editor.ts'
import { sqliteEditor } from './sqlite/editor.ts'

/** Built-in function: name and the signature shown as completion detail. */
export type SqlFunction = [name: string, args: string]

export interface EditorDialect {
  codemirror: SQLDialect
  formatter: SqlLanguage
  /** Built-in functions beyond the common ones of app/utils/sql-functions.ts. */
  functions: SqlFunction[]
}

export const editorDialects: Record<SplitDialect, EditorDialect> = {
  postgres: postgresEditor,
  mysql: mysqlEditor,
  mssql: mssqlEditor,
  duckdb: duckdbEditor,
  sqlite: sqliteEditor,
  clickhouse: clickhouseEditor,
  oracle: oracleEditor,
  hana: hanaEditor,
}
