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
  const first = firstRows(sink, limit)
  return wb.runTab(key, async (s) => {
    try {
      await s.stream(sql, first.sink, params)
    } catch (e) {
      // The stop of `firstRows`, wrapped or not by the driver.
      if (!first.full()) throw e
    }
  })
}

/**
 * A sink that passes on the first `limit` rows to `sink`. Then it refuses the next batch: a sink that fails is the
 * only way RowSink has to stop a driver's stream, so the stream fails once the sink is `full`.
 */
function firstRows(sink: RowSink, limit: number): { sink: RowSink; full: () => boolean } {
  let left = limit
  return {
    sink: {
      columns: (columns) => sink.columns(columns),
      rows: async (rows) => {
        if (left > 0) {
          await sink.rows(rows.length > left ? rows.slice(0, left) : rows)
          left -= rows.length
        }
        if (left <= 0) throw new StreamFull()
      },
    },
    full: () => left <= 0,
  }
}

class StreamFull extends Error {
  constructor() {
    super('The stream has all the rows it needs.')
  }
}
