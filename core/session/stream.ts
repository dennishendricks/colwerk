// Streams the full result of a statement through a tab's session, or only its first rows
import type { QueryParams } from '../sql/params.ts'
import type { RowSink } from '../types/index.ts'
import type { SessionKey } from './session-key.ts'
import { refuseWrites, type Workbench } from './workbench.ts'

/**
 * Streams the full result through the tab's session (same session state as `execute`); with `limit` only its first
 * rows, the driver then stops reading.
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
  return wb.runTab(key, (s) => s.stream(sql, limit === undefined ? sink : firstRows(sink, limit), params))
}

/** A sink that passes on the first `limit` rows to `sink`, then tells the driver it has enough. */
function firstRows(sink: RowSink, limit: number): RowSink {
  let left = limit
  return {
    columns: (columns) => sink.columns(columns),
    rows: async (rows) => {
      if (left <= 0) return false
      const more = await sink.rows(rows.length > left ? rows.slice(0, left) : rows)
      left -= rows.length
      return left > 0 && more
    },
  }
}
