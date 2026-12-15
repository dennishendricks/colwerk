// Size limits of the results the editor gets: long cells are cut, their full values kept for a while to be fetched one
// at a time, and rows past a budget of characters per run are left out (the result set counts as truncated)
import { AppError, type CellValue, type CutCell, type QueryResult } from '../types/index.ts'

/** Characters of one cell sent to the editor (strings; other values as JSON). */
export const CELL_CHARS = 65_536
/** Characters of the rows of one run (all its result sets together) or one page of "load more", after cutting. */
export const RUN_CHARS = 50_000_000
/** Characters of the full values of cut cells kept for all tabs together; the oldest are dropped first. */
export const KEPT_CHARS = 100_000_000
/** Rows of one result the editor loads at most; past it the full result can still be exported. */
export const MAX_LOADED_ROWS = 500_000
/** Bytes of a request body to /api. */
export const API_BODY_BYTES = 50_000_000

const cellChars = (value: CellValue) =>
  typeof value === 'string' ? value : value !== null && typeof value === 'object' ? JSON.stringify(value) : undefined

/** Full values of cut cells per tab, within KEPT_CHARS in all. */
export class CellCache {
  private values = new Map<number, { tabId: string; value: CellValue; size: number }>()
  private size = 0
  private next = 0

  constructor(private limit = KEPT_CHARS) {}

  /**
   * How many of the leading `rows` fit into `budget` characters (at least one while nothing is `used` yet). Their cells
   * longer than CELL_CHARS are cut in place to their first characters (a string), with the full value kept; the cut
   * cells' `row` counts from `offset`. Cells are measured after cutting, other values than strings and JSON as text.
   */
  fit(
    tabId: string,
    rows: CellValue[][],
    budget: number,
    used = 0,
    offset = 0,
  ): { count: number; cut: CutCell[]; used: number } {
    const cut: CutCell[] = []
    let count = 0
    for (; count < rows.length; count++) {
      const row = rows[count]!
      let size = 0
      const long: { column: number; text: string }[] = []
      row.forEach((value, column) => {
        const text = cellChars(value)
        if (text !== undefined && text.length > CELL_CHARS) long.push({ column, text })
        size += text === undefined ? String(value).length : Math.min(text.length, CELL_CHARS)
      })
      if (used + size > budget && used > 0) break
      used += size
      for (const { column, text } of long) {
        cut.push({ row: offset + count, column, length: text.length, key: this.keep(tabId, row[column]!, text.length) })
        row[column] = text.slice(0, CELL_CHARS)
      }
    }
    return { count, cut, used }
  }

  /** The full value of a cut cell of the tab; fails when it is no longer kept. */
  get(tabId: string, key: number): CellValue {
    const entry = this.values.get(key)
    if (!entry || entry.tabId !== tabId) {
      throw new AppError('cellGone', 'The full value is no longer kept. Run the query again.')
    }
    return entry.value
  }

  /** Forgets the values of a closed tab. */
  drop(tabId: string) {
    for (const [key, entry] of this.values) {
      if (entry.tabId === tabId) {
        this.values.delete(key)
        this.size -= entry.size
      }
    }
  }

  private keep(tabId: string, value: CellValue, size: number): number {
    const key = this.next++
    this.values.set(key, { tabId, value, size })
    this.size += size
    for (const [old, entry] of this.values) {
      if (this.size <= this.limit) break
      this.values.delete(old)
      this.size -= entry.size
    }
    return key
  }
}

/**
 * The result sets of one run within RUN_CHARS together: the rows past it are left out and their set marked truncated,
 * long cells cut (see `CellCache.fit`). Changes `result` in place.
 */
export function limitResult(cells: CellCache, tabId: string, result: QueryResult, budget = RUN_CHARS): QueryResult {
  let used = 0
  for (const set of result.resultSets) {
    const fitted = cells.fit(tabId, set.rows, budget, used)
    used = fitted.used
    if (fitted.cut.length) set.cut = fitted.cut
    if (fitted.count < set.rows.length) {
      set.rows.length = fitted.count
      set.truncated = true
    }
  }
  return result
}
