// The open database sessions of the server: one per editor tab, metadata sessions per connection, cached introspection
import { Connector } from './connector.ts'
import { IntrospectionCache } from './introspection-cache.ts'
import { writingStatement } from '../sql/guard.ts'
import { isReadOnlyStatement, isSelectStatement, splitStatements } from '../sql/split.ts'
import { dmlKind, dryRunDialects } from '../sql/dml.ts'
import { DEFAULT_SCAN_ROWS, type PlanWarning } from '../analysis/plan-check.ts'
import {
  AppError,
  type ConnectionConfig,
  DbError,
  type IntrospectRequest,
  type IntrospectResult,
  type QueryResult,
  type RowSink,
  type ServerSession,
  type Session,
  type SessionAction,
  type TransactionState,
} from '../types/index.ts'
import { editDialects, saveEdits } from './table-edit.ts'
import type { PlanFormat } from '../engine/runtime.ts'
import { type Page, PageCursor } from './page-cursor.ts'
import type { QueryParams } from '../sql/params.ts'
import { tableStats, type TableStats } from '../analysis/column-stats.ts'
import { explainPlan, planScans } from '../analysis/plans.ts'
import { closeWithin, CONNECTION_LOST, withTimeout } from './utils.ts'
import { introspect } from '../engine/catalog.ts'
import { CellCache, RUN_CHARS } from './result-limits.ts'
import { planCheckDialects, sqlDialect, sqlDialects } from '../../engines/index.ts'
import { dialectRuntimes } from '../../engines/drivers.ts'

const MONITOR_TIMEOUT = 15
const monitorTab = (connectionId: string) => `monitor:${connectionId}`

const PLAN_CHECK_STATEMENTS = 10

// A tab session idle for longer is checked with the dialect's `ping` before its next statement (sleep, NAT timeouts,
// server restarts); a ping that fails or takes longer than PING_TIMEOUT_MS counts as a lost connection.
const PING_AFTER_MS = 30_000
const PING_TIMEOUT_MS = 5_000

// A result's stream held open for its next page (`loadMore`) is closed after this long without one. Below
// PING_AFTER_MS, and below MySQL's default `net_write_timeout` (60 s), after which the server drops the statement.
const CURSOR_IDLE_MS = 20_000

// A metadata session unused for this long is closed (the next introspection opens a new one), so idle connections do
// not hold server connections or die unnoticed during sleep.
const META_IDLE_MS = 10 * 60_000

// A tab session unused for this long is closed, unless a transaction is open: closing it would roll back the user's
// work without a word, so it stays until the user ends it (or the tab's window is gone, see `closeTabs`).
const TAB_IDLE_MS = 60 * 60_000
// Introspection is cancelled after this long (e.g. a catalog query waiting on the schema lock of an open ALTER TABLE),
// so the metadata queue of the connection goes on.
const INTROSPECT_TIMEOUT = 120

interface MetaSession {
  connectionId: string
  session: Promise<Session>
  queue: Promise<unknown>
  /** Calls queued or running. */
  pending: number
  usedAt: number
  idle?: ReturnType<typeof setTimeout>
  /** Closed by `dropMeta`; calls still queued on it open a new session. */
  dropped?: boolean
}

interface TabSession {
  connectionId: string
  database?: string
  session: Promise<Session>
  busy: boolean
  /** When the last statement finished (or the session was opened). */
  usedAt: number
  /** The state `execute` saw last; undefined if the driver cannot tell. */
  transaction?: TransactionState
  /** Opened in place of a session found lost; reported once by `execute`. */
  reconnected?: boolean
  /** The stream of the result `loadMore` read last, held open for its next page; closed by any other use. */
  cursor?: PageCursor
  idle?: ReturnType<typeof setTimeout>
}

/**
 * Owns all open database sessions:
 * - one dedicated session per editor tab (so transactions and session state stay per tab)
 * - one metadata session per connection and database, used serially for introspection
 * - an introspection cache, filled lazily
 *
 * `database` switches to another database of the server; undefined is the one configured in the connection.
 */
export class Workbench {
  private tabs = new Map<string, TabSession>()
  // Keyed by connection and database (metaKey).
  private meta = new Map<string, MetaSession>()
  private cache = new IntrospectionCache()
  // Connections the user disconnected: no sessions are opened until `connect` (frees DuckDB's file lock for other tools).
  private disconnected = new Set<string>()
  // Tabs whose session the workbench closed on its own (idle, window gone), and whether a transaction was open:
  // their next use reports it.
  private closedTabs = new Map<string, boolean>()
  private connector: Connector
  /** Full values of the cells the editor got cut (`limitResult` on `execute`'s results, `loadMore`). */
  readonly cells = new CellCache()

  /** `saveHostKey` records the host key of an SSH server on the first connect. */
  constructor(
    private resolveConfig: (connectionId: string) => Promise<ConnectionConfig>,
    saveHostKey: (connectionId: string, fingerprint: string) => Promise<void> = async () => {},
  ) {
    this.connector = new Connector(saveHostKey)
  }

  async test(config: ConnectionConfig): Promise<void> {
    const session = await this.connector.connect(config, `test:${crypto.randomUUID()}`, false)
    await session.close()
  }

  /** Read-only connections: refuses scripts with a statement that may write, before anything runs. */
  private async refuseWrites(connectionId: string, sql: string): Promise<void> {
    const config = await this.resolveConfig(connectionId)
    if (!config.readOnly) return
    const statement = writingStatement(sql, sqlDialect(config.dialect))
    if (!statement) return
    const err = new AppError('readOnly', 'The connection is read-only: the statement may change data or structures.', {
      code: 'EREADONLY',
    })
    err.position = statement.from
    throw err
  }

  /**
   * Cancels the statement when it has not finished after `timeoutSeconds` (connecting does not count).
   * Result and error carry the session's transaction state: a failed statement can leave a transaction open.
   * `reconnected`: the tab's session was lost while idle and replaced by a new one (session state is gone).
   */
  async execute(
    tabId: string,
    connectionId: string,
    sql: string,
    rowLimit: number,
    timeoutSeconds: number,
    database?: string,
    params?: QueryParams,
  ): Promise<QueryResult> {
    await this.refuseWrites(connectionId, sql)
    return this.runTab(tabId, connectionId, database, async (s, tab) => {
      const transaction = async () => (tab.transaction = await s.transactionState().catch(() => undefined))
      const reconnected = tab.reconnected
      tab.reconnected = undefined
      try {
        return {
          ...(await withTimeout(s, timeoutSeconds, () => s.execute(sql, { rowLimit, params }))),
          transaction: await transaction(),
          ...(reconnected && { reconnected }),
        }
      } catch (err) {
        if (err instanceof DbError && !CONNECTION_LOST.has(err.code ?? '')) err.transaction = await transaction()
        throw err
      }
    })
  }

  /**
   * The execution plan of exactly one statement as text (Showplan XML or JSON where `format` says so), in
   * the tab's session (same session state as `execute`). `analyze` runs the statement, so it is only accepted for
   * read-only statements and not on SQLite, ClickHouse or HANA.
   */
  async explain(
    tabId: string,
    connectionId: string,
    sql: string,
    analyze: boolean,
    timeoutSeconds: number,
    database?: string,
    params?: QueryParams,
  ): Promise<{ plan: string; durationMs: number; format?: PlanFormat }> {
    const dialect = sqlDialect((await this.resolveConfig(connectionId)).dialect)
    // Checked here, not only in the UI: Postgres and DuckDB would run a second statement as such.
    const ranges = splitStatements(sql, dialect)
    if (ranges.length !== 1) throw new AppError('explainSingle', 'Only a single statement can be explained.')
    const statement = sql.slice(ranges[0]!.from, ranges[0]!.to)
    if (analyze && (!sqlDialects[dialect].analyze || !isReadOnlyStatement(statement, dialect))) {
      throw new AppError(
        'analyzeReadOnly',
        'ANALYZE executes the statement and is only available for read-only statements.',
      )
    }
    return this.runTab(tabId, connectionId, database, (s) =>
      explainPlan(s, dialect, statement, analyze, timeoutSeconds, () => this.closeTab(tabId), params),
    )
  }

  /**
   * Runs exactly one INSERT, UPDATE, DELETE or MERGE as `begin; <statement>; rollback` and reports the affected rows
   * (null: not reported). It gets a session of its own, so the tab's transaction is untouched (MySQL's `start
   * transaction` would commit it); the tab's temporary tables and `SET` options are not visible to it.
   */
  async dryRun(
    tabId: string,
    connectionId: string,
    sql: string,
    timeoutSeconds: number,
    database?: string,
    params?: QueryParams,
  ): Promise<{ affectedRows: number | null; durationMs: number }> {
    const config = await this.resolveConfig(connectionId)
    if (config.readOnly) throw new AppError('dryRunReadOnly', 'The connection is read-only.')
    if (!dryRunDialects.includes(config.dialect)) {
      throw new AppError('dryRunUnsupported', 'A dry run is not available for this database.')
    }
    const statement = sql.trim()
    if (!dmlKind(statement, sqlDialect(config.dialect))) {
      throw new AppError(
        'dryRunStatement',
        'A dry run is only available for a single INSERT, UPDATE, DELETE or MERGE statement.',
      )
    }
    return this.runOnce(`dry:${tabId}`, connectionId, database, async (s) => {
      const d = sqlDialects[sqlDialect(config.dialect)]
      await dialectRuntimes[sqlDialect(config.dialect)].checkDryRun?.(s, statement)
      await s.execute(d.transaction!.begin, { rowLimit: 1 })
      let lost = false
      try {
        const r = await withTimeout(s, timeoutSeconds, () => s.execute(statement, { rowLimit: 1, params }))
        return { affectedRows: r.affectedRows ?? (r.resultSets.length ? null : 0), durationMs: r.durationMs }
      } catch (e) {
        lost = CONNECTION_LOST.has((e as DbError).code ?? '')
        throw e
      } finally {
        // Closing the session afterwards also rolls back if this fails, or if the connection is lost.
        if (!lost) await s.execute(d.transaction!.rollback, { rowLimit: 1 })
      }
    })
  }

  /**
   * Tables that the plans (EXPLAIN, never ANALYZE) of the first statements of `sql` read completely, with at least the
   * connection's `scanRowThreshold` rows. Runs in the tab's session (same temp tables and search path as `execute`);
   * a statement whose EXPLAIN fails is skipped.
   */
  async planWarnings(
    tabId: string,
    connectionId: string,
    sql: string,
    database?: string,
    params?: QueryParams,
  ): Promise<PlanWarning[]> {
    const config = await this.resolveConfig(connectionId)
    const d = sqlDialect(config.dialect)
    if (!planCheckDialects.includes(d)) return []
    const candidates = splitStatements(sql, d)
      .slice(0, PLAN_CHECK_STATEMENTS)
      .map((r) => sql.slice(r.from, r.to))
      .filter((text) => isSelectStatement(text, d) || (sqlDialects[d].planCheck!.dml && dmlKind(text, d)))
    const scans = await this.runTab(tabId, connectionId, database, (s) =>
      planScans(s, d, candidates, () => this.closeTab(tabId), params),
    )
    const threshold = config.scanRowThreshold ?? DEFAULT_SCAN_ROWS
    const warnings = new Map<string, PlanWarning>()
    for (const { statement, scan } of scans) {
      let rows = scan.rows
      if (rows === undefined && scan.schema) {
        const tables = await this.introspect(
          connectionId,
          { kind: 'tables', schema: scan.schema },
          false,
          database,
        ).catch(() => [])
        const table =
          tables.find((t) => t.name === scan.table) ??
          tables.find((t) => t.name.toLowerCase() === scan.table.toLowerCase())
        rows = table?.rowEstimate ?? undefined
      }
      if (rows === undefined || rows < threshold) continue
      const table = scan.schema ? `${scan.schema}.${scan.table}` : scan.table
      if (rows > (warnings.get(table)?.rows ?? 0)) warnings.set(table, { statement, table, rows })
    }
    return [...warnings.values()]
  }

  /**
   * Streams the full result through the tab's session (same session state as `execute`); with `limit` only its first
   * rows, the statement is then aborted.
   */
  async stream(
    tabId: string,
    connectionId: string,
    sql: string,
    sink: RowSink,
    database?: string,
    params?: QueryParams,
    limit?: number,
  ): Promise<void> {
    await this.refuseWrites(connectionId, sql)
    if (limit === undefined) return this.runTab(tabId, connectionId, database, (s) => s.stream(sql, sink, params))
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
    return this.runTab(tabId, connectionId, database, (s) =>
      s.stream(sql, limited, params).catch((e) => {
        if (left > 0) throw e
      }),
    )
  }

  /**
   * The `rowLimit` rows after the first `offset` ones of a single read-only statement. The stream of the previous page
   * is read on if it ended at `offset` and nothing else ran in the tab since; otherwise the statement runs again in the
   * tab's session and its first `offset` rows are skipped (without ORDER BY the order may differ from the first run).
   * A page holds fewer rows when they exceed RUN_CHARS, long cells are cut (`cells`).
   */
  async loadMore(
    tabId: string,
    connectionId: string,
    sql: string,
    offset: number,
    rowLimit: number,
    timeoutSeconds: number,
    database?: string,
    params?: QueryParams,
  ): Promise<Page> {
    // Running the statement again must not repeat side effects.
    if (!isReadOnlyStatement(sql, sqlDialect((await this.resolveConfig(connectionId)).dialect))) {
      throw new AppError('loadMoreReadOnly', 'More rows can only be loaded for a single read-only statement.')
    }
    return this.runTab(
      tabId,
      connectionId,
      database,
      async (s, tab, kept) => {
        const cursor = kept ?? new PageCursor(s, sql, offset, rowLimit, params)
        try {
          const page = await withTimeout(s, timeoutSeconds, () =>
            cursor.next(rowLimit, (rows) => this.cells.fit(tabId, rows, RUN_CHARS, 0, offset)),
          )
          if (page.truncated) {
            tab.cursor = cursor
            cursor.closeWhenIdle(CURSOR_IDLE_MS)
          } else await cursor.close()
          return page
        } catch (e) {
          // A statement that did not settle after its cancel keeps the stream open (see withTimeout).
          await closeWithin(cursor)
          throw e
        }
      },
      (c) => !c.closed && c.sql === sql && c.offset === offset && JSON.stringify(c.params) === JSON.stringify(params),
    )
  }

  /**
   * Saves grid edits: the statements run in one transaction in a session of their own, so the tab's own transaction
   * is never committed or rolled back. A statement that changes no row (changed or deleted meanwhile) rolls back all.
   */
  async applyEdits(
    tabId: string,
    connectionId: string,
    statements: string[],
    timeoutSeconds: number,
    database?: string,
  ): Promise<{ affectedRows: number; durationMs: number }> {
    const config = await this.resolveConfig(connectionId)
    if (config.readOnly) throw new AppError('editReadOnly', 'The connection is read-only.')
    if (!editDialects.includes(config.dialect)) {
      throw new AppError('editUnsupported', 'Editing is not available for this database.')
    }
    return this.runOnce(`edit:${tabId}`, connectionId, database, (s) =>
      saveEdits(s, sqlDialect(config.dialect), statements, timeoutSeconds),
    )
  }

  /**
   * Runs `fn` in a session of its own that is closed afterwards. A call while another one runs is refused and leaves
   * that call's session open.
   */
  private async runOnce<T>(
    id: string,
    connectionId: string,
    database: string | undefined,
    fn: (s: Session) => Promise<T>,
  ): Promise<T> {
    if (this.tabs.get(id)?.busy) throw new AppError('busy', 'A statement is already running in this tab.')
    try {
      return await this.runTab(id, connectionId, database, fn)
    } finally {
      await this.closeTab(id)
    }
  }

  /**
   * Runs `fn` in the tab's session, opened on first use. A session idle for a while is pinged first: if it is lost,
   * a new one takes its place, unless a transaction was open; then the error says the transaction is gone.
   * The tab's open cursor is closed first, unless `reuse` accepts it; then `fn` gets it.
   */
  private async runTab<T>(
    tabId: string,
    connectionId: string,
    database: string | undefined,
    fn: (s: Session, tab: TabSession, cursor?: PageCursor) => Promise<T>,
    reuse?: (cursor: PageCursor) => boolean,
  ): Promise<T> {
    const other = (t: TabSession) => t.connectionId !== connectionId || t.database !== database
    let tab = this.tabs.get(tabId)
    let reopened = false
    if (!tab && this.closedTabs.has(tabId)) {
      const transaction = this.closedTabs.get(tabId)
      this.closedTabs.delete(tabId)
      if (transaction) {
        throw new AppError(
          'tabSessionClosedTransaction',
          'The session of the tab was closed because its window was no longer open; the open transaction was rolled back.',
          { code: 'ECONNLOST' },
        )
      }
      reopened = true
    }
    if (tab && other(tab)) {
      await this.closeTab(tabId)
      // Another call may have opened a session for the tab meanwhile: it is used or refused below, never replaced.
      tab = this.tabs.get(tabId)
      if (tab && other(tab)) throw new AppError('busy', 'A statement is already running in this tab.')
    }
    tab ??= this.openTab(tabId, connectionId, database)
    if (tab.busy) throw new AppError('busy', 'A statement is already running in this tab.')
    tab.busy = true
    clearTimeout(tab.idle)
    if (reopened) tab.reconnected = true
    try {
      const cursor = tab.cursor
      tab.cursor = undefined
      const kept = cursor && reuse?.(cursor) ? cursor : undefined
      if (cursor && !kept) await cursor.close()
      let session = await tab.session
      // A failed transaction refuses the ping on Postgres and DuckDB; it is rolled back first anyway.
      if (
        !kept &&
        Date.now() - tab.usedAt > PING_AFTER_MS &&
        tab.transaction !== 'failed' &&
        !(await this.alive(session, connectionId))
      ) {
        this.tabs.delete(tabId)
        void session.close().catch(() => {})
        if (tab.transaction === 'open') {
          throw new AppError(
            'connectionLostTransaction',
            'The connection to the database was lost; the open transaction was rolled back.',
            { code: 'ECONNLOST' },
          )
        }
        tab = this.openTab(tabId, connectionId, database)
        tab.busy = true
        tab.reconnected = true
        session = await tab.session
      }
      return await fn(session, tab, kept)
    } catch (e) {
      if (CONNECTION_LOST.has((e as DbError).code ?? '')) {
        // Nothing left to cancel: the connection is gone, or withTimeout cancelled already.
        tab.busy = false
        await this.closeTab(tabId)
      }
      throw e
    } finally {
      tab.busy = false
      tab.usedAt = Date.now()
      this.closeWhenIdle(tabId, tab)
    }
  }

  /** Closes the tab's session after TAB_IDLE_MS without use, unless a transaction is open (see TAB_IDLE_MS). */
  private closeWhenIdle(tabId: string, tab: TabSession) {
    if (this.tabs.get(tabId) !== tab || (tab.transaction && tab.transaction !== 'idle')) return
    tab.idle = setTimeout(() => {
      if (this.tabs.get(tabId) !== tab || tab.busy) return
      this.closedTabs.set(tabId, false)
      this.closeTab(tabId).catch(() => {})
    }, TAB_IDLE_MS)
    tab.idle.unref?.()
  }

  /**
   * Closes the sessions of the tabs of a window that is gone, open transactions included; a statement still running
   * keeps its session. The next use of such a tab reports what happened.
   */
  async closeTabs(tabIds: string[]): Promise<void> {
    const closing: Promise<void>[] = []
    for (const tabId of tabIds) {
      const tab = this.tabs.get(tabId)
      if (!tab || tab.busy) continue
      this.closedTabs.set(tabId, !!tab.transaction && tab.transaction !== 'idle')
      closing.push(this.closeTab(tabId))
    }
    await Promise.all(closing)
  }

  private openTab(tabId: string, connectionId: string, database: string | undefined): TabSession {
    const tab: TabSession = {
      connectionId,
      database,
      session: this.open(connectionId, database),
      busy: false,
      usedAt: Date.now(),
    }
    tab.session.catch(() => this.tabs.get(tabId) === tab && this.tabs.delete(tabId))
    this.tabs.set(tabId, tab)
    return tab
  }

  /** Whether the session still answers the dialect's ping within PING_TIMEOUT_MS. */
  private async alive(s: Session, connectionId: string): Promise<boolean> {
    const ping = sqlDialects[sqlDialect((await this.resolveConfig(connectionId)).dialect)].ping
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<false>((resolve) => (timer = setTimeout(() => resolve(false), PING_TIMEOUT_MS)))
    try {
      return await Promise.race([
        s.execute(ping, { rowLimit: 1 }).then(
          () => true,
          () => false,
        ),
        timeout,
      ])
    } finally {
      clearTimeout(timer)
    }
  }

  async cancel(tabId: string): Promise<void> {
    // The tab's own session, its dry run and its grid save (see `dryRun`, `applyEdits`).
    for (const id of [tabId, `dry:${tabId}`, `edit:${tabId}`]) {
      const tab = this.tabs.get(id)
      // A session that failed to open has nothing to cancel.
      const session = await tab?.session.catch(() => undefined)
      if (tab?.busy && session) await session.cancel()
    }
  }

  /**
   * The server's sessions, in a session of its own per connection: the metadata session may be waiting on the very
   * locks the monitor is there to look into.
   */
  sessions(connectionId: string): Promise<ServerSession[]> {
    return this.runTab(monitorTab(connectionId), connectionId, undefined, (s) =>
      withTimeout(s, MONITOR_TIMEOUT, async () => {
        if (!s.sessions) throw new AppError('sessionsUnsupported', 'The database has no session monitor.')
        return s.sessions()
      }),
    )
  }

  /** Cancels the running statement of a server session, or terminates it (monitor session, see `sessions`). */
  stopSession(connectionId: string, id: string, action: SessionAction): Promise<void> {
    return this.runTab(monitorTab(connectionId), connectionId, undefined, (s) =>
      withTimeout(s, MONITOR_TIMEOUT, async () => {
        if (!s.stopSession) throw new AppError('sessionsUnsupported', 'The database has no session monitor.')
        return s.stopSession(id, action)
      }),
    )
  }

  closeMonitor(connectionId: string): Promise<void> {
    return this.closeTab(monitorTab(connectionId))
  }

  async closeTab(tabId: string): Promise<void> {
    const tab = this.tabs.get(tabId)
    if (!tab) return
    this.tabs.delete(tabId)
    clearTimeout(tab.idle)
    if (tab.cursor) await closeWithin(tab.cursor)
    await tab.session.then(
      async (s) => {
        // Closing the session alone does not stop a running statement on every server (Postgres keeps running it
        // until it tries to send results). Neither the cancel nor the close may hang the closing of the tab.
        if (tab.busy) await closeWithin({ close: () => s.cancel().catch(() => {}) })
        await closeWithin(s)
      },
      () => {},
    )
  }

  introspect<R extends IntrospectRequest>(
    connectionId: string,
    request: R,
    refresh = false,
    database?: string,
  ): Promise<IntrospectResult<R>> {
    // DDL is fetched on demand and must reflect the current definition.
    const run = () =>
      this.runMeta(connectionId, database, (s) => withTimeout(s, INTROSPECT_TIMEOUT, () => introspect(s, request)))
    if (request.kind === 'ddl') return run()
    if (refresh) this.cache.invalidate(connectionId, request, database)
    return this.cache.get(connectionId, database, request, run)
  }

  /** Runs `fn` on the metadata session of the connection (serially with introspection), e.g. for catalog queries. */
  metadata<T>(connectionId: string, database: string | undefined, fn: (s: Session) => Promise<T>): Promise<T> {
    return this.runMeta(connectionId, database, fn)
  }

  /**
   * Column statistics of a table or materialized view (core/analysis/column-stats.ts), on the metadata session: from the catalog,
   * and a sample of limited size where it has none. Once `signal` aborts, the statistics are skipped if they have not
   * started yet, so an abandoned request does not hold up the introspection queued behind it.
   */
  async tableStats(
    connectionId: string,
    schema: string,
    table: string,
    database?: string,
    signal?: AbortSignal,
  ): Promise<TableStats> {
    const info = (await this.introspect(connectionId, { kind: 'tables', schema }, false, database)).find(
      (t) => t.name === table,
    )
    if (!info || info.kind === 'view') {
      throw new AppError('statsTable', 'Statistics are available for tables and materialized views only.')
    }
    const columns = await this.introspect(connectionId, { kind: 'columns', schema, table }, false, database)
    const dialect = sqlDialect((await this.resolveConfig(connectionId)).dialect)
    return this.runMeta(connectionId, database, (s) => {
      signal?.throwIfAborted()
      return tableStats(s, dialect, schema, table, columns, info.rowEstimate)
    })
  }

  /** The number of tab sessions with a transaction open, as their last statement saw it. */
  openTransactions(): number {
    return [...this.tabs.values()].filter((t) => t.transaction && t.transaction !== 'idle').length
  }

  /** Whether a tab session of the connection has a transaction open, as its last statement saw it. */
  hasOpenTransaction(connectionId: string): boolean {
    return [...this.tabs.values()].some(
      (t) => t.connectionId === connectionId && t.transaction && t.transaction !== 'idle',
    )
  }

  /** Closes every session of a connection and drops its cache (after edit/delete). */
  async closeConnection(connectionId: string): Promise<void> {
    this.cache.invalidate(connectionId)
    const closing: Promise<void>[] = []
    for (const [key, meta] of this.meta) {
      if (meta.connectionId === connectionId) closing.push(this.dropMeta(key, meta))
    }
    for (const [tabId, tab] of this.tabs) {
      if (tab.connectionId === connectionId) closing.push(this.closeTab(tabId))
    }
    await Promise.all(closing)
  }

  /** Closes every session of a connection and keeps it closed until `connect`. */
  async disconnect(connectionId: string): Promise<void> {
    this.disconnected.add(connectionId)
    await this.closeConnection(connectionId)
  }

  connect(connectionId: string): void {
    this.disconnected.delete(connectionId)
  }

  isDisconnected(connectionId: string): boolean {
    return this.disconnected.has(connectionId)
  }

  async closeAll(): Promise<void> {
    await Promise.all(
      [...new Set([...this.meta.values(), ...this.tabs.values()].map((s) => s.connectionId))].map((id) =>
        this.closeConnection(id),
      ),
    )
  }

  private async open(connectionId: string, database?: string): Promise<Session> {
    if (this.disconnected.has(connectionId)) {
      throw new AppError('disconnected', 'The connection is disconnected.', { code: 'EDISCONNECTED' })
    }
    const config = await this.resolveConfig(connectionId)
    return this.connector.connect({ ...config, database: database ?? config.database }, connectionId, true)
  }

  /**
   * Runs `fn` on the metadata session of the connection and database, one call after the other. A session idle for
   * META_IDLE_MS is closed; a call that finds the connection lost runs once more in a new session.
   */
  private runMeta<T>(
    connectionId: string,
    database: string | undefined,
    fn: (s: Session) => Promise<T>,
    retry = true,
  ): Promise<T> {
    const key = JSON.stringify([connectionId, database ?? null])
    let meta = this.meta.get(key)
    // The idle timer may not have fired yet after the computer slept.
    if (meta && !meta.pending && Date.now() - meta.usedAt > META_IDLE_MS) {
      this.dropMeta(key, meta).catch(() => {})
      meta = undefined
    }
    if (!meta) {
      const session = this.open(connectionId, database)
      const created: MetaSession = { connectionId, session, queue: Promise.resolve(), pending: 0, usedAt: Date.now() }
      session.catch(() => this.meta.get(key) === created && this.meta.delete(key))
      this.meta.set(key, created)
      meta = created
    }
    const entry = meta
    clearTimeout(entry.idle)
    entry.pending++
    const run = entry.queue.then(async () => {
      try {
        // Dropped while this call waited (lost connection, timeout that could not be cancelled): a new session.
        if (entry.dropped) return await this.runMeta(connectionId, database, fn, retry)
        return await fn(await entry.session)
      } catch (e) {
        if (!CONNECTION_LOST.has((e as DbError).code ?? '')) throw e
        if (this.meta.get(key) === entry) this.dropMeta(key, entry).catch(() => {})
        // ECONNLOST here: a statement that settled neither after its timeout nor after its cancel; it would only hang again.
        if (!retry || (e as DbError).code === 'ECONNLOST') throw e
        return this.runMeta(connectionId, database, fn, false)
      } finally {
        entry.usedAt = Date.now()
        if (!--entry.pending && this.meta.get(key) === entry) {
          entry.idle = setTimeout(() => this.dropMeta(key, entry).catch(() => {}), META_IDLE_MS)
          entry.idle.unref?.()
        }
      }
    })
    entry.queue = run.catch(() => {})
    return run
  }

  private async dropMeta(key: string, meta: MetaSession): Promise<void> {
    clearTimeout(meta.idle)
    meta.dropped = true
    if (this.meta.get(key) === meta) this.meta.delete(key)
    await meta.session.then(
      (s) => closeWithin(s),
      () => {},
    )
  }
}
