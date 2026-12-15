// Pages of a read-only statement's result from one stream held open between them, so "load more" reads on where
// the last page ended instead of running the statement again
import type { QueryParams } from '../sql/params.ts'
import type { CellValue, CutCell, Session } from '../types/index.ts'

export interface Page {
  rows: CellValue[][]
  truncated: boolean
  cut?: CutCell[]
}

/** How many of a page's leading rows it keeps, and its cut cells (core/session/result-limits.ts). */
export type PageFit = (rows: CellValue[][]) => { count: number; cut: CutCell[] }

/**
 * The stream waits in the driver (`RowSink.rows` is awaited) while a full page and the row after it are buffered;
 * `next` hands out the page and lets it read on. `close` aborts the statement. Nothing else may use the session
 * until the cursor is closed.
 */
export class PageCursor {
  /** Rows of the result before the next page. */
  offset: number
  closed = false
  private buffer: CellValue[][] = []
  private ended = false
  private error: unknown
  private waiting?: { resolve: (page: Page) => void; reject: (e: unknown) => void }
  private resume?: { resolve: () => void; reject: (e: unknown) => void }
  private idleTimer?: ReturnType<typeof setTimeout>
  private fit?: PageFit
  private done: Promise<void>

  constructor(
    s: Session,
    readonly sql: string,
    offset: number,
    private pageSize: number,
    readonly params?: QueryParams,
  ) {
    this.offset = offset
    let skip = offset
    this.done = s
      .stream(
        sql,
        {
          columns() {},
          rows: async (chunk) => {
            if (this.closed) throw new Error('cursor closed')
            const start = Math.min(skip, chunk.length)
            skip -= start
            for (let i = start; i < chunk.length; i++) this.buffer.push(chunk[i]!)
            while (this.buffer.length > this.pageSize) {
              if (this.waiting) this.deliver()
              // Closed while reading ahead after a page: nobody waits for the rows.
              else if (this.closed) throw new Error('cursor closed')
              else await new Promise<void>((resolve, reject) => (this.resume = { resolve, reject }))
            }
          },
        },
        params,
      )
      .then(
        () => {
          this.ended = true
          if (this.waiting) this.deliver()
        },
        (e) => {
          this.ended = true
          if (!this.closed) this.error = e
          this.waiting?.reject(e)
          this.waiting = undefined
        },
      )
  }

  /**
   * The next `pageSize` rows, or as many of them as `fit` keeps (the others start the page after); `truncated` if more
   * follow.
   */
  next(pageSize: number, fit?: PageFit): Promise<Page> {
    clearTimeout(this.idleTimer)
    if (this.error) return Promise.reject(this.error)
    this.pageSize = pageSize
    this.fit = fit
    const page = new Promise<Page>((resolve, reject) => (this.waiting = { resolve, reject }))
    if (this.buffer.length > pageSize || this.ended) this.deliver()
    else {
      this.resume?.resolve()
      this.resume = undefined
    }
    return page
  }

  /** Closes the cursor if `next` is not called within `ms`: an open statement holds locks and server resources. */
  closeWhenIdle(ms: number) {
    clearTimeout(this.idleTimer)
    this.idleTimer = setTimeout(() => void this.close(), ms)
  }

  /** Aborts the statement; resolves once the session is free again. */
  close(): Promise<void> {
    clearTimeout(this.idleTimer)
    this.closed = true
    this.resume?.reject(new Error('cursor closed'))
    this.resume = undefined
    return this.done
  }

  private deliver() {
    const rows = this.buffer.splice(0, this.pageSize)
    const fitted = this.fit?.(rows)
    if (fitted && fitted.count < rows.length) this.buffer = rows.splice(fitted.count).concat(this.buffer)
    this.offset += rows.length
    const waiting = this.waiting!
    this.waiting = undefined
    waiting.resolve({
      rows,
      truncated: this.buffer.length > 0 || !this.ended,
      ...(fitted?.cut.length && { cut: fitted.cut }),
    })
  }
}
