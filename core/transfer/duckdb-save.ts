// Saves the tables and views of a files connection's in-memory DuckDB database as tables of a DuckDB file.
import { sqlDialects } from '../../engines/index.ts'
import type { Workbench } from '../session/workbench.ts'

const { quoteIdent, stringLiteral } = sqlDialects.duckdb

/**
 * Attaches the file at `path` (created if missing) in the connection's session and copies every table and view into
 * it as a table, so views of data files become their data. Tables of the same name are replaced, others kept.
 * Answers with the number of tables written.
 */
export function saveToDuckdb(workbench: Workbench, connectionId: string, path: string): Promise<number> {
  return workbench.metadata(connectionId, undefined, async (s) => {
    const run = async (sql: string) => (await s.execute(sql, { rowLimit: 100_000 })).resultSets[0]?.rows ?? []
    const relations = (await run(
      `select schema_name, table_name from duckdb_tables() where database_name = current_database()
       union all
       select schema_name, view_name from duckdb_views() where database_name = current_database() and not internal`,
    )) as string[][]
    await run(`attach ${stringLiteral(path)} as colwerk_save`)
    try {
      for (const [schema, name] of relations) {
        const [q, t] = [quoteIdent(schema!), quoteIdent(name!)]
        await run(`create schema if not exists colwerk_save.${q}`)
        await run(`create or replace table colwerk_save.${q}.${t} as select * from ${q}.${t}`)
      }
    } finally {
      await run('detach colwerk_save')
    }
    return relations.length
  })
}
