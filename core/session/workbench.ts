// The open database sessions of the server: one per owner and purpose (editor tab, MCP call, compare, import),
// metadata sessions per connection, cached introspection
import { Connector } from './connector.ts'
import { IntrospectionCache } from './introspection-cache.ts'
import { writingStatement } from '../sql/guard.ts'
import { isReadOnlyStatement } from '../sql/split.ts'
import {
  AppError,
  type ConnectionConfig,
  DbError,
  type IntrospectRequest,
  type IntrospectResult,
  type QueryResult,
  type Session,
  type TransactionState,
} from '../types/index.ts'
import { type Page, PageCursor } from './page-cursor.ts'
import type { QueryParams } from '../sql/params.ts'
import { closeWithin, CONNECTION_LOST, withTimeout } from './utils.ts'
import { introspect } from '../engine/catalog.ts'
import { CellCache, RUN_CHARS } from './result-limits.ts'
import type { ConnectionRef, SessionKey, SessionPurpose, SessionScope } from './session-key.ts'
import { sqlDialect, sqlDialects } from '../../engines/index.ts'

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
  scope: SessionScope
  session: Promise<Session>
  queue: Promise<unknown>
  /** Calls queued or running. */
  pending: number
  usedAt: number
  idle?: ReturnType<typeof setTimeout>
  /** Closed by `dropMeta`; calls still queued on it open a new session. */
  dropped?: boolean
}

export interface TabSession {
  connectionId: string
  scope: SessionScope
  database?: string
  owner: string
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

// Tab sessions by owner and purpose.
const tabKey = (key: SessionKey) => JSON.stringify([key.owner, key.purpose ?? 'main'])

/** Read-only connections: refuses scripts with a statement that may write, before anything runs. */
export function refuseWrites(config: ConnectionConfig, sql: string): void {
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
 * Owns all open database sessions:
 * - one dedicated session per owner and purpose (session-key.ts), e.g. per editor tab (so transactions and session
 *   state stay per tab)
 * - one metadata session per connection, scope and database, used serially for introspection
 * - an introspection cache per scope, filled lazily
 *
 * `database` switches to another database of the server; undefined is the one configured in the connection. The
 * features on top of these sessions (plans, dry runs, grid saves, the session monitor, streams) live next to their
 * topic in core/analysis and core/session.
 */
export class Workbench {
  // Keyed by owner and purpose (tabKey).
  private tabs = new Map<string, TabSession>()
  // Keyed by connection, scope and database (see runMeta).
  private meta = new Map<string, MetaSession>()
  private caches: Record<SessionScope, IntrospectionCache> = {
    ui: new IntrospectionCache(),
    mcp: new IntrospectionCache(),
  }
  // Connections the user disconnected: no sessions are opened until `connect` (frees DuckDB's file lock for other tools).
  private disconnected = new Set<string>()
  // Tab sessions the workbench closed on its own (idle, window gone), and whether a transaction was open:
  // their next use reports it.
  private closedTabs = new Map<string, boolean>()
  private connector: Connector
  /** Full values of the cells the editor got cut (`limitResult` on `execute`'s results, `loadMore`). */
  readonly cells = new CellCache()

  /** `saveHostKey` records the host key of an SSH server on the first connect. */
  constructor(
    private resolveConfig: (connectionId: string, scope: SessionScope) => Promise<ConnectionConfig>,
    saveHostKey: (connectionId: string, fingerprint: string) => Promise<void> = async () => {},
  ) {
    this.connector = new Connector(saveHostKey)
  }

  /** The configuration sessions of the connection connect with in `scope`. */
  config(connectionId: string, scope: SessionScope = 'ui'): Promise<ConnectionConfig> {
    return this.resolveConfig(connectionId, scope)
  }

  async test(config: ConnectionConfig): Promise<void> {
    // A tunnel of its own: the configuration is not saved yet.
    const session = await this.connector.connect(config, crypto.randomUUID(), false)
    await session.close()
  }

  /**
   * Cancels the statement when it has not finished after `timeoutSeconds` (connecting does not count).
   * Result and error carry the session's transaction state: a failed statement can leave a transaction open.
   * `reconnected`: the tab's session was lost while idle and replaced by a new one (session state is gone).
   */
  async execute(
    key: SessionKey,
    sql: string,
    rowLimit: number,
    timeoutSeconds: number,
    params?: QueryParams,
  ): Promise<QueryResult> {
    refuseWrites(await this.config(key.connectionId, key.scope), sql)
    return this.runTab(key, async (s, tab) => {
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
   * The `rowLimit` rows after the first `offset` ones of a single read-only statement. The stream of the previous page
   * is read on if it ended at `offset` and nothing else ran in the tab since; otherwise the statement runs again in the
   * tab's session and its first `offset` rows are skipped (without ORDER BY the order may differ from the first run).
   * A page holds fewer rows when they exceed RUN_CHARS, long cells are cut (`cells`).
   */
  async loadMore(
    key: SessionKey,
    sql: string,
    offset: number,
    rowLimit: number,
    timeoutSeconds: number,
    params?: QueryParams,
  ): Promise<Page> {
    // Running the statement again must not repeat side effects.
    if (!isReadOnlyStatement(sql, sqlDialect((await this.config(key.connectionId, key.scope)).dialect))) {
      throw new AppError('loadMoreReadOnly', 'More rows can only be loaded for a single read-only statement.')
    }
    return this.runTab(
      key,
      async (s, tab, kept) => {
        const cursor = kept ?? new PageCursor(s, sql, offset, rowLimit, params)
        try {
          const page = await withTimeout(s, timeoutSeconds, () =>
            cursor.next(rowLimit, (rows) => this.cells.fit(key.owner, rows, RUN_CHARS, 0, offset)),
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
   * Runs `fn` in a session of its own that is closed afterwards. A call while another one runs is refused and leaves
   * that call's session open.
   */
  async runOnce<T>(key: SessionKey, fn: (s: Session) => Promise<T>): Promise<T> {
    if (this.tabs.get(tabKey(key))?.busy) throw new AppError('busy', 'A statement is already running in this tab.')
    try {
      return await this.runTab(key, fn)
    } finally {
      await this.closeSession(tabKey(key))
    }
  }

  /**
   * Runs `fn` in the key's session, opened on first use. A session idle for a while is pinged first: if it is lost,
   * a new one takes its place, unless a transaction was open; then the error says the transaction is gone.
   * The session's open cursor is closed first, unless `reuse` accepts it; then `fn` gets it.
   */
  async runTab<T>(
    key: SessionKey,
    fn: (s: Session, tab: TabSession, cursor?: PageCursor) => Promise<T>,
    reuse?: (cursor: PageCursor) => boolean,
  ): Promise<T> {
    const id = tabKey(key)
    const { connectionId, scope = 'ui', database } = key
    const other = (t: TabSession) => t.connectionId !== connectionId || t.scope !== scope || t.database !== database
    let tab = this.tabs.get(id)
    let reopened = false
    if (!tab && this.closedTabs.has(id)) {
      const transaction = this.closedTabs.get(id)
      this.closedTabs.delete(id)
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
      await this.closeSession(id)
      // Another call may have opened a session for the tab meanwhile: it is used or refused below, never replaced.
      tab = this.tabs.get(id)
      if (tab && other(tab)) throw new AppError('busy', 'A statement is already running in this tab.')
    }
    tab ??= this.openTab(key)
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
        !(await this.alive(session, key))
      ) {
        this.tabs.delete(id)
        void session.close().catch(() => {})
        if (tab.transaction === 'open') {
          throw new AppError(
            'connectionLostTransaction',
            'The connection to the database was lost; the open transaction was rolled back.',
            { code: 'ECONNLOST' },
          )
        }
        tab = this.openTab(key)
        tab.busy = true
        tab.reconnected = true
        session = await tab.session
      }
      return await fn(session, tab, kept)
    } catch (e) {
      if (CONNECTION_LOST.has((e as DbError).code ?? '')) {
        // Nothing left to cancel: the connection is gone, or withTimeout cancelled already.
        tab.busy = false
        await this.closeSession(id)
      }
      throw e
    } finally {
      tab.busy = false
      tab.usedAt = Date.now()
      this.closeWhenIdle(id, tab)
    }
  }

  /** Closes the tab's session after TAB_IDLE_MS without use, unless a transaction is open (see TAB_IDLE_MS). */
  private closeWhenIdle(id: string, tab: TabSession) {
    if (this.tabs.get(id) !== tab || (tab.transaction && tab.transaction !== 'idle')) return
    tab.idle = setTimeout(() => {
      if (this.tabs.get(id) !== tab || tab.busy) return
      this.closedTabs.set(id, false)
      this.closeSession(id).catch(() => {})
    }, TAB_IDLE_MS)
    tab.idle.unref?.()
  }

  /**
   * Closes the sessions of the tabs of a window that is gone, open transactions included; a statement still running
   * keeps its session. The next use of such a tab reports what happened.
   */
  async closeTabs(owners: string[]): Promise<void> {
    const closing: Promise<void>[] = []
    for (const [id, tab] of this.tabs) {
      if (!owners.includes(tab.owner) || tab.busy) continue
      this.closedTabs.set(id, !!tab.transaction && tab.transaction !== 'idle')
      closing.push(this.closeSession(id))
    }
    await Promise.all(closing)
  }

  private openTab(key: SessionKey): TabSession {
    const id = tabKey(key)
    const tab: TabSession = {
      connectionId: key.connectionId,
      scope: key.scope ?? 'ui',
      database: key.database,
      owner: key.owner,
      session: this.open(key),
      busy: false,
      usedAt: Date.now(),
    }
    tab.session.catch(() => this.tabs.get(id) === tab && this.tabs.delete(id))
    this.tabs.set(id, tab)
    return tab
  }

  /** Whether the session still answers the dialect's ping within PING_TIMEOUT_MS. */
  private async alive(s: Session, ref: ConnectionRef): Promise<boolean> {
    const ping = sqlDialects[sqlDialect((await this.config(ref.connectionId, ref.scope)).dialect)].ping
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

  /** Cancels the running statements of all sessions of `owner` (e.g. a tab's own, its dry run and its grid save). */
  async cancel(owner: string): Promise<void> {
    for (const tab of [...this.tabs.values()].filter((t) => t.owner === owner)) {
      // A session that failed to open has nothing to cancel.
      const session = await tab.session.catch(() => undefined)
      if (tab.busy && session) await session.cancel()
    }
  }

  /** Closes the sessions of `owner`, or only the one for `purpose`; a running statement is cancelled first. */
  async close(owner: string, purpose?: SessionPurpose): Promise<void> {
    if (purpose) return this.closeSession(tabKey({ connectionId: '', owner, purpose }))
    await Promise.all([...this.tabs].filter(([, t]) => t.owner === owner).map(([id]) => this.closeSession(id)))
  }

  private async closeSession(id: string): Promise<void> {
    const tab = this.tabs.get(id)
    if (!tab) return
    this.tabs.delete(id)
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
    scope: SessionScope = 'ui',
  ): Promise<IntrospectResult<R>> {
    // DDL is fetched on demand and must reflect the current definition.
    const run = () =>
      this.runMeta({ connectionId, scope, database }, (s) =>
        withTimeout(s, INTROSPECT_TIMEOUT, () => introspect(s, request)),
      )
    if (request.kind === 'ddl') return run()
    if (refresh) this.caches[scope].invalidate(connectionId, request, database)
    return this.caches[scope].get(connectionId, database, request, run)
  }

  /** Runs `fn` on the metadata session of the connection (serially with introspection), e.g. for catalog queries. */
  metadata<T>(
    connectionId: string,
    database: string | undefined,
    fn: (s: Session) => Promise<T>,
    scope: SessionScope = 'ui',
  ): Promise<T> {
    return this.runMeta({ connectionId, scope, database }, fn)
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

  /**
   * Closes every session of a connection and drops its cache (after edit/delete); with `scope` only those of the
   * scope.
   */
  async closeConnection(connectionId: string, scope?: SessionScope): Promise<void> {
    const of = (s: { connectionId: string; scope: SessionScope }) =>
      s.connectionId === connectionId && (!scope || s.scope === scope)
    for (const [name, cache] of Object.entries(this.caches))
      if (!scope || name === scope) cache.invalidate(connectionId)
    const closing: Promise<void>[] = []
    for (const [key, meta] of this.meta) {
      if (of(meta)) closing.push(this.dropMeta(key, meta))
    }
    for (const [id, tab] of this.tabs) {
      if (of(tab)) closing.push(this.closeSession(id))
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

  private async open({ connectionId, scope = 'ui', database }: ConnectionRef): Promise<Session> {
    if (this.disconnected.has(connectionId)) {
      throw new AppError('disconnected', 'The connection is disconnected.', { code: 'EDISCONNECTED' })
    }
    const config = await this.resolveConfig(connectionId, scope)
    return this.connector.connect({ ...config, database: database ?? config.database }, connectionId, true)
  }

  /**
   * Runs `fn` on the metadata session of the connection, scope and database, one call after the other. A session
   * idle for META_IDLE_MS is closed; a call that finds the connection lost runs once more in a new session.
   */
  private runMeta<T>(ref: ConnectionRef, fn: (s: Session) => Promise<T>, retry = true): Promise<T> {
    const { connectionId, scope = 'ui', database } = ref
    const key = JSON.stringify([connectionId, scope, database ?? null])
    let meta = this.meta.get(key)
    // The idle timer may not have fired yet after the computer slept.
    if (meta && !meta.pending && Date.now() - meta.usedAt > META_IDLE_MS) {
      this.dropMeta(key, meta).catch(() => {})
      meta = undefined
    }
    if (!meta) {
      const session = this.open(ref)
      const created: MetaSession = {
        connectionId,
        scope,
        session,
        queue: Promise.resolve(),
        pending: 0,
        usedAt: Date.now(),
      }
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
        if (entry.dropped) return await this.runMeta(ref, fn, retry)
        return await fn(await entry.session)
      } catch (e) {
        if (!CONNECTION_LOST.has((e as DbError).code ?? '')) throw e
        if (this.meta.get(key) === entry) this.dropMeta(key, entry).catch(() => {})
        // ECONNLOST here: a statement that settled neither after its timeout nor after its cancel; it would only hang again.
        if (!retry || (e as DbError).code === 'ECONNLOST') throw e
        return this.runMeta(ref, fn, false)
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
