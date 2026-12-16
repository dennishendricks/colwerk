// Server only: MySQL's and MariaDB's JSON plans, the plan check's full scans, column statistics, the dry run's check
// for tables that cannot roll back and compare (./compare.ts)
import { mysqlScans } from '../../core/analysis/plan-check.ts'
import { type DialectRuntime, explainLines } from '../../core/engine/runtime.ts'
import { referencedTables } from '../../core/sql/tables.ts'
import { AppError, type Session } from '../../core/types/index.ts'
import { mysqlSql } from './dialect.ts'
import { mysqlStats } from './stats.ts'
import { mysqlCompare } from './compare.ts'

export const mysqlRuntime: DialectRuntime = {
  compare: mysqlCompare,
  explain: async (ctx) => {
    // One JSON document.
    const plan = await explainLines(ctx, ctx.analyze ? 'analyze format=json' : 'explain format=json')
    return { plan: JSON.stringify(JSON.parse(plan), null, 2), format: 'mysql' }
  },
  async planScans(ctx) {
    const set = (await ctx.run(`explain format=json ${ctx.statement}`)).resultSets[0]
    return set ? mysqlScans(set.rows[0]![0]!) : []
  },
  checkDryRun: checkTransactional,
  columnStats: mysqlStats,
}

/** Refuses tables whose engine cannot roll back (a NULL engine is a view). */
async function checkTransactional(s: Session, statement: string) {
  const lit = (v: string) => mysqlSql.stringLiteral(v)
  for (const { schema, name } of referencedTables(statement, 'mysql')) {
    const result = await s.execute(
      `select engine from information_schema.tables where table_schema = ${schema ? lit(schema) : 'database()'} and table_name = ${lit(name)}`,
      { rowLimit: 1 },
    )
    const row = result.resultSets[0]?.rows[0]
    if (!row) continue
    const engine = String(row[0] ?? 'VIEW')
    if (engine.toLowerCase() !== 'innodb') {
      throw new AppError(
        'dryRunNonTransactional',
        `${name} uses the ${engine} engine, which cannot roll back changes.`,
        {
          params: { table: name, engine },
        },
      )
    }
  }
}
