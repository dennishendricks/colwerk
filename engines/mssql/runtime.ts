// Server only: SQL Server's Showplan XML, the plan check's scans of SHOWPLAN_ALL, the statistics histograms and compare
// (./compare.ts)
import { mssqlScans } from '../../core/analysis/plan-check.ts'
import type { DialectRuntime } from '../../core/engine/runtime.ts'
import { bindParams, type QueryParam, type QueryParams } from '../../core/sql/params.ts'
import { AppError, type QueryResult } from '../../core/types/index.ts'
import { mssqlStats } from './stats.ts'
import { mssqlCompare } from './compare.ts'

const SHOWPLAN_COLUMN = 'Microsoft SQL Server 2005 XML Showplan'

/**
 * Under SHOWPLAN nothing sent through sp_executesql is compiled, so bound variables are declared without a value
 * instead: the plan is the one for an unknown value, as for a local variable.
 */
function declared(statement: string, params?: QueryParams): string {
  const bound = bindParams(statement, 'mssql', params)
  if (!bound.values.length) return statement
  const type = ({ type, value }: QueryParam) =>
    type === 'boolean'
      ? 'bit'
      : type !== 'number'
        ? 'nvarchar(max)'
        : /^\s*-?\d+\s*$/.test(value ?? '')
          ? 'bigint'
          : `decimal(38, ${(value ?? '').split('.')[1]?.trim().length ?? 0})`
  return `declare ${bound.values.map((v, i) => `@p${i + 1} ${type(v)}`).join(', ')};\n${bound.sql}`
}

export const mssqlRuntime: DialectRuntime = {
  compare: mssqlCompare,
  async explain({ session: s, statement, analyze, run, dropSession, params }) {
    // SHOWPLAN_XML must be alone in its batch; while it is on, statements return plans instead of running, so a
    // session that cannot switch it off again is dropped. STATISTICS XML runs the statement and sends the actual
    // plan as a result set after its rows: as one batch of several statements the driver reads past the row
    // limit instead of cancelling, which would lose the plan.
    const option = analyze ? 'statistics xml' : 'showplan_xml'
    let result: QueryResult
    try {
      if (analyze) {
        result = await run(`set statistics xml on;\n${statement}\n;\nset statistics xml off`, 1)
      } else {
        await run('set showplan_xml on')
        result = await run(declared(statement, params))
      }
    } finally {
      await s.execute(`set ${option} off`, { rowLimit: 1 }).catch(dropSession)
    }
    const xml = result.resultSets.find((set) => set.columns[0]?.name === SHOWPLAN_COLUMN)?.rows[0]?.[0]
    if (typeof xml !== 'string') throw new AppError('planMissing', 'SQL Server returned no execution plan.')
    return { plan: xml, format: 'showplan' }
  },
  // SHOWPLAN must be alone in its batch; see `explain`.
  async planScans({ session: s, statement, run, dropSession, params }) {
    try {
      await run('set showplan_all on')
      return (await run(declared(statement, params))).resultSets.flatMap(mssqlScans)
    } finally {
      await s.execute('set showplan_all off', { rowLimit: 1 }).catch(dropSession)
    }
  },
  columnStats: mssqlStats,
}
