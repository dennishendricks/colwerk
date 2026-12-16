// Streams the full result of a statement through a tab's session, or only its first rows
import type { QueryParams } from '../sql/params.ts'
import type { RowSink } from '../types/index.ts'
import type { SessionKey } from './session-key.ts'
import { refuseWrites, type Workbench } from './workbench.ts'

/**
 * Streams the full result through the tab's session (same session state as `execute`); with `limit` only its first
 * rows, the statement is then aborted.
 */
export async function streamResult(
  wb: Workbench,
  key: SessionKey,
  sql: string,
  sink: RowSink,
  params?: QueryParams,
  limit?: number,
): Promise<void> {
  refuseWrites(await wb.config(key.connectionId, key.scope), sql)
  if (limit === undefined) return wb.runTab(key, (s) => s.stream(sql, sink, params))
  let left = limit
  const limited: RowSink = {
    columns: (columns) => sink.columns(columns),
    rows: async (rows) => {
      if (left <= 0) throw new Error('limit reached')
      await sink.rows(rows.length > left ? rows.slice(0, left) : rows)
      left -= rows.length
      if (left <= 0) throw new Error('limit reached')
    },
  }
  return wb.runTab(key, (s) =>
    s.stream(sql, limited, params).catch((e) => {
      if (left > 0) throw e
    }),
  )
}
