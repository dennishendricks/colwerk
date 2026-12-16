// Column statistics of a table without reading it whole: the optimizer's statistics from the catalog, and for the
// columns the catalog has none for a sample of at most SAMPLE_ROWS rows; nothing here gathers statistics
import { type SplitDialect, sqlDialects } from '../../engines/index.ts'
import { dialectRuntimes } from '../../engines/drivers.ts'
import { profileColumn } from './column-profile.ts'
import { qualified } from '../engine/dialect.ts'
import { connectionFor, type ConnectionRef } from '../session/session-key.ts'
import { CONNECTION_LOST, withTimeout } from '../session/utils.ts'
import type { Workbench } from '../session/workbench.ts'
import { AppError, type CellValue, type ColumnInfo, DbError, type ResultSet, type Session } from '../types/index.ts'

export const SAMPLE_ROWS = 10_000
const TIMEOUT_SECONDS = 30

/** What a dialect reads from the catalog for one column; a field it cannot tell is left out. */
export interface CatalogColumnStats {
  /** Share of NULL values, 0-1. */
  nullFraction?: number
  distinct?: number
  min?: CellValue
  max?: CellValue
  /** Most frequent values with their share of the rows, most frequent first. */
  top?: { value: CellValue; fraction: number }[]
}

export interface CatalogStats {
  /** When the statistics were gathered last (ISO 8601), if the catalog tells. */
  analyzedAt?: string | null
  /** By column name; columns without statistics are left out. */
  columns: Record<string, CatalogColumnStats>
}

/** Input of a dialect runtime's `columnStats`: the table, its row estimate and a runner for catalog queries. */
export interface StatsContext {
  schema: string
  table: string
  rows: number | null
  /** String literal of the dialect. */
  literal: (value: string) => string
  run: (sql: string) => Promise<ResultSet | undefined>
}

export interface ColumnStats {
  name: string
  type: string
  /** Where the values come from; `mixed`: the catalog, and the sample for the fields it lacks. */
  source: 'catalog' | 'sample' | 'mixed'
  nullFraction: number | null
  /** From the sample: the distinct values in the sample, a lower bound. */
  distinct: number | null
  min: CellValue
  max: CellValue
  top: { value: CellValue; fraction: number }[]
}

export interface TableStats {
  /** Row estimate of the catalog. */
  rows: number | null
  analyzedAt: string | null
  /** The sample read for columns without catalog statistics: random pages, or the first rows. */
  sample: { rows: number; method: 'pages' | 'first' } | null
  /** Statement that gathers statistics, shown (never run) when the catalog has none for the table. */
  gatherStats: string | null
  columns: ColumnStats[]
}

const FIELDS = ['nullFraction', 'distinct', 'min', 'max', 'top'] as const

/** Statistics of the columns of a table (or materialized view); `rows`: the catalog's row estimate. */
export async function tableStats(
  s: Session,
  dialect: SplitDialect,
  schema: string,
  table: string,
  columns: ColumnInfo[],
  rows: number | null,
): Promise<TableStats> {
  const d = sqlDialects[dialect]
  const { columnStats } = dialectRuntimes[dialect]
  const run = async (sql: string) =>
    (await withTimeout(s, TIMEOUT_SECONDS, () => s.execute(sql, { rowLimit: SAMPLE_ROWS }))).resultSets[0]
  let catalog: CatalogStats = { columns: {} }
  if (columnStats) {
    try {
      catalog = await columnStats({ schema, table, rows, literal: (v) => d.stringLiteral(v), run })
    } catch (e) {
      // Statistics views the login may not read, or that the server version lacks: the sample stands in.
      if (!(e instanceof DbError) || CONNECTION_LOST.has(e.code ?? '')) throw e
    }
  }

  // The sample reads only the columns the catalog leaves incomplete, with a row limit, so never the whole table.
  const missing = columns.filter((c) => FIELDS.some((f) => catalog.columns[c.name]?.[f] === undefined))
  const sampled = new Map<string, Omit<ColumnStats, 'name' | 'type' | 'source'>>()
  let sample: TableStats['sample'] = null
  if (missing.length) {
    const list = missing.map((c) => d.quoteIdent(c.name)).join(', ')
    const from = qualified(d, [schema, table])
    // Twice the share needed, as pages hold different numbers of rows; above half the table the first rows will do.
    const percent = rows && d.tableSample ? ((2 * SAMPLE_ROWS) / rows) * 100 : 100
    let set: ResultSet | undefined
    let method: 'pages' | 'first' = 'pages'
    if (percent < 50)
      set = await run(d.selectFirst(list, `${from} ${d.tableSample!(Number(percent.toPrecision(2)))}`, SAMPLE_ROWS))
    // A too small sample of an outdated estimate: the first rows instead.
    if (!set?.rows.length) {
      method = 'first'
      set = await run(d.selectFirst(list, from, SAMPLE_ROWS))
    }
    const n = set?.rows.length ?? 0
    sample = { rows: n, method }
    set?.columns.forEach((c, i) => {
      const p = profileColumn(set.rows.map((r) => r[i] ?? null))
      sampled.set(c.name, {
        nullFraction: n ? p.nulls / n : null,
        distinct: p.distinct,
        min: p.min,
        max: p.max,
        top: p.top.map((t) => ({ value: t.value, fraction: t.count / n })),
      })
    })
  }

  return {
    rows,
    analyzedAt: catalog.analyzedAt ?? null,
    sample,
    gatherStats: Object.keys(catalog.columns).length ? null : (d.gatherStats?.(schema, table) ?? null),
    columns: columns.map((c) => {
      const known = catalog.columns[c.name] ?? {}
      const fallback = sampled.get(c.name)
      const fromCatalog = FIELDS.filter((f) => known[f] !== undefined).length
      return {
        name: c.name,
        type: c.type,
        source: fromCatalog === FIELDS.length ? 'catalog' : fromCatalog ? 'mixed' : 'sample',
        nullFraction: known.nullFraction ?? fallback?.nullFraction ?? null,
        distinct: known.distinct ?? fallback?.distinct ?? null,
        min: known.min !== undefined ? known.min : (fallback?.min ?? null),
        max: known.max !== undefined ? known.max : (fallback?.max ?? null),
        top: known.top ?? fallback?.top ?? [],
      }
    }),
  }
}

/**
 * Column statistics of a table or materialized view (see `tableStats`), on the connection's metadata session: from the
 * catalog, and a sample of limited size where it has none. Once `signal` aborts, the statistics are skipped if they
 * have not started yet, so an abandoned request does not hold up the introspection queued behind it.
 */
export async function tableStatsOf(
  wb: Workbench,
  ref: ConnectionRef,
  schema: string,
  table: string,
  signal?: AbortSignal,
): Promise<TableStats> {
  const { connectionId, database, scope } = ref
  const info = (await wb.introspect(connectionId, { kind: 'tables', schema }, false, database, scope)).find(
    (t) => t.name === table,
  )
  if (!info || info.kind === 'view') {
    throw new AppError('statsTable', 'Statistics are available for tables and materialized views only.')
  }
  const columns = await wb.introspect(connectionId, { kind: 'columns', schema, table }, false, database, scope)
  const { dialect } = await connectionFor(wb, ref)
  return wb.metadata(
    connectionId,
    database,
    (s) => {
      signal?.throwIfAborted()
      return tableStats(s, dialect, schema, table, columns, info.rowEstimate)
    },
    scope,
  )
}
