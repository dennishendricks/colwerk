import { loadDriver } from './registry.ts'
import { secrets } from './secrets.ts'
import { writingStatement } from './sql-guard.ts'
import { openTunnel, type Tunnel } from './ssh-tunnel.ts'
import { isReadOnlyStatement, isSelectStatement, splitStatements } from './sql-split.ts'
import { dmlKind, dryRunDialects } from './sql-dml.ts'
import { DEFAULT_SCAN_ROWS, type PlanWarning, planCheckDialects } from './plan-check.ts'
import {
  AppError,
  type CellValue,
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
  isSchemaObjectRequest,
} from './types.ts'
import { editDialects } from './table-edit.ts'
import type { PlanFormat } from './dialect.ts'
import { explainPlan, planScans } from './plans.ts'
import { CONNECTION_LOST, releasing, withTimeout } from './session-utils.ts'
import { engines, sqlDialect, sqlDialects } from '../engines/index.ts'

const MONITOR_TIMEOUT = 15
const monitorTab = (connectionId: string) => `monitor:${connectionId}`

const PLAN_CHECK_STATEMENTS = 10

// A tab session idle for longer is checked with the dialect's `ping` before its next statement (sleep, NAT timeouts,
// server restarts); a ping that fails or takes longer than PING_TIMEOUT_MS counts as a lost connection.
const PING_AFTER_MS = 30_000
const PING_TIMEOUT_MS = 5_000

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
  private meta = new Map<string, { connectionId: string; session: Promise<Session>; queue: Promise<unknown> }>()
  private cache = new Map<string, Promise<unknown>>()
  // Connections the user disconnected: no sessions are opened until `connect` (frees DuckDB's file lock for other tools).
  private disconnected = new Set<string>()

  // SSH tunnels by connection, shared by its sessions and closed with the last one.
  private tunnels = new Map<string, { refs: number; tunnel: Promise<Tunnel> }>()

  /** `saveHostKey` records the host key of an SSH server on the first connect. */
  constructor(
    private resolveConfig: (connectionId: string) => Promise<ConnectionConfig>,
    private saveHostKey: (connectionId: string, fingerprint: string) => Promise<void> = async () => {},
  ) {}

  async test(config: ConnectionConfig): Promise<void> {
    const session = await this.connectSession(config, `test:${crypto.randomUUID()}`, false)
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
  ): Promise<QueryResult> {
    await this.refuseWrites(connectionId, sql)
    return this.runTab(tabId, connectionId, database, async (s, tab) => {
      const transaction = async () => (tab.transaction = await s.transactionState().catch(() => undefined))
      const reconnected = tab.reconnected
      tab.reconnected = undefined
      try {
        return {
          ...(await withTimeout(s, timeoutSeconds, () => s.execute(sql, { rowLimit }))),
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
      explainPlan(s, dialect, statement, analyze, timeoutSeconds, () => this.closeTab(tabId)),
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
    const id = `dry:${tabId}`
    try {
      return await this.runTab(id, connectionId, database, async (s) => {
        const d = sqlDialects[sqlDialect(config.dialect)]
        await d.checkDryRun?.(s, statement)
        await s.execute(d.transaction!.begin, { rowLimit: 1 })
        try {
          const r = await withTimeout(s, timeoutSeconds, () => s.execute(statement, { rowLimit: 1 }))
          return { affectedRows: r.affectedRows ?? (r.resultSets.length ? null : 0), durationMs: r.durationMs }
        } finally {
          // Closing the session below also rolls back if this fails.
          await s.execute(d.transaction!.rollback, { rowLimit: 1 })
        }
      })
    } finally {
      await this.closeTab(id)
    }
  }

  /**
   * Tables that the plans (EXPLAIN, never ANALYZE) of the first statements of `sql` read completely, with at least the
   * connection's `scanRowThreshold` rows. Runs in the tab's session (same temp tables and search path as `execute`);
   * a statement whose EXPLAIN fails is skipped.
   */
  async planWarnings(tabId: string, connectionId: string, sql: string, database?: string): Promise<PlanWarning[]> {
    const config = await this.resolveConfig(connectionId)
    const d = sqlDialect(config.dialect)
    if (!planCheckDialects.includes(d)) return []
    const candidates = splitStatements(sql, d)
      .slice(0, PLAN_CHECK_STATEMENTS)
      .map((r) => sql.slice(r.from, r.to))
      .filter((text) => isSelectStatement(text, d) || (sqlDialects[d].planCheck!.dml && dmlKind(text, d)))
    const scans = await this.runTab(tabId, connectionId, database, (s) =>
      planScans(s, d, candidates, () => this.closeTab(tabId)),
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

  /** Streams the full result through the tab's session (same session state as `execute`). */
  async stream(tabId: string, connectionId: string, sql: string, sink: RowSink, database?: string): Promise<void> {
    await this.refuseWrites(connectionId, sql)
    return this.runTab(tabId, connectionId, database, (s) => s.stream(sql, sink))
  }

  /**
   * The `rowLimit` rows after the first `offset` ones of a single read-only statement: it runs again in the tab's
   * session (`stream`), which is aborted once they are read. Without ORDER BY the order may differ from the first run.
   */
  async loadMore(
    tabId: string,
    connectionId: string,
    sql: string,
    offset: number,
    rowLimit: number,
    timeoutSeconds: number,
    database?: string,
  ): Promise<{ rows: CellValue[][]; truncated: boolean }> {
    // Running the statement again must not repeat side effects.
    if (!isReadOnlyStatement(sql, sqlDialect((await this.resolveConfig(connectionId)).dialect))) {
      throw new AppError('loadMoreReadOnly', 'More rows can only be loaded for a single read-only statement.')
    }
    const rows: CellValue[][] = []
    let skip = offset
    let truncated = false
    await this.runTab(tabId, connectionId, database, (s) =>
      withTimeout(s, timeoutSeconds, () =>
        s
          .stream(sql, {
            columns() {},
            async rows(chunk) {
              const start = Math.min(skip, chunk.length)
              skip -= start
              for (const row of chunk.slice(start)) {
                if (rows.length === rowLimit) {
                  truncated = true
                  // Rejecting aborts the statement: the rows after this page are not needed.
                  throw new Error('page complete')
                }
                rows.push(row)
              }
            },
          })
          .catch((e) => {
            if (!truncated) throw e
          }),
      ),
    )
    return { rows, truncated }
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
    const id = `edit:${tabId}`
    try {
      return await this.runTab(id, connectionId, database, async (s) => {
        const started = performance.now()
        const run = (sql: string) => withTimeout(s, timeoutSeconds, () => s.execute(sql, { rowLimit: 1 }))
        let affectedRows = 0
        try {
          await s.execute(sqlDialects[sqlDialect(config.dialect)].transaction!.begin, { rowLimit: 1 })
          for (const [i, sql] of statements.entries()) {
            const changed = (await run(sql)).affectedRows ?? 0
            if (!changed) {
              throw new AppError('editRowCount', `Statement ${i + 1} changed no row; nothing was saved.`, {
                params: { n: i + 1 },
              })
            }
            affectedRows += changed
          }
          await run('commit')
        } catch (e) {
          await s.execute('rollback', { rowLimit: 1 }).catch(() => {})
          throw e
        }
        return { affectedRows, durationMs: performance.now() - started }
      })
    } finally {
      await this.closeTab(id)
    }
  }

  /**
   * Runs `fn` in the tab's session, opened on first use. A session idle for a while is pinged first: if it is lost,
   * a new one takes its place, unless a transaction was open; then the error says the transaction is gone.
   */
  private async runTab<T>(
    tabId: string,
    connectionId: string,
    database: string | undefined,
    fn: (s: Session, tab: TabSession) => Promise<T>,
  ): Promise<T> {
    let tab = this.tabs.get(tabId)
    if (tab && (tab.connectionId !== connectionId || tab.database !== database)) {
      await this.closeTab(tabId)
      tab = undefined
    }
    tab ??= this.openTab(tabId, connectionId, database)
    if (tab.busy) throw new AppError('busy', 'A statement is already running in this tab.')
    tab.busy = true
    try {
      let session = await tab.session
      // A failed transaction refuses the ping on Postgres and DuckDB; it is rolled back first anyway.
      if (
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
      return await fn(session, tab)
    } catch (e) {
      if (CONNECTION_LOST.has((e as DbError).code ?? '')) await this.closeTab(tabId)
      throw e
    } finally {
      tab.busy = false
      tab.usedAt = Date.now()
    }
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
    // The tab's own session and its dry run (see `dryRun`).
    for (const id of [tabId, `dry:${tabId}`]) {
      const tab = this.tabs.get(id)
      if (tab?.busy) await (await tab.session).cancel()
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
    await tab.session.then(
      (s) => s.close(),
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
    if (request.kind === 'ddl') return this.runMeta(connectionId, database, (s) => s.introspect(request))
    const key = JSON.stringify([
      connectionId,
      database ?? null,
      request.kind,
      'schema' in request ? request.schema : '',
      'table' in request ? request.table : '',
    ])
    if (refresh) this.invalidate(connectionId, request, database)
    let result = this.cache.get(key) as Promise<IntrospectResult<R>> | undefined
    if (!result) {
      result = this.runMeta(connectionId, database, (s) => s.introspect(request))
      result.catch(() => this.cache.delete(key))
      this.cache.set(key, result)
    }
    return result
  }

  /** Runs `fn` on the metadata session of the connection (serially with introspection), e.g. for catalog queries. */
  metadata<T>(connectionId: string, database: string | undefined, fn: (s: Session) => Promise<T>): Promise<T> {
    return this.runMeta(connectionId, database, fn)
  }

  /** Closes every session of a connection and drops its cache (after edit/delete). */
  async closeConnection(connectionId: string): Promise<void> {
    this.invalidate(connectionId)
    const closing: Promise<void>[] = []
    for (const [key, meta] of this.meta) {
      if (meta.connectionId !== connectionId) continue
      this.meta.delete(key)
      closing.push(
        meta.session.then(
          (s) => s.close(),
          () => {},
        ),
      )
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

  /** Drops cached entries of a connection; with a request only that entry and everything below it, in the request's database. */
  private invalidate(connectionId: string, request?: IntrospectRequest, database?: string) {
    const prefix = JSON.stringify([connectionId]).slice(0, -1)
    for (const key of this.cache.keys()) {
      if (!key.startsWith(prefix)) continue
      const [, db, kind, schema, table] = JSON.parse(key) as [string, string | null, string, string, string]
      if (request && db !== (database ?? null)) continue
      const below =
        !request ||
        request.kind === 'schemas' ||
        (request.kind === 'databases' && kind === 'databases') ||
        (request.kind === 'tables' && schema === request.schema) ||
        // Refreshing a table (its columns) also drops its indexes and foreign keys.
        (request.kind === 'columns' &&
          (kind === 'columns' || kind === 'indexes' || kind === 'foreignKeys') &&
          schema === request.schema &&
          table === request.table) ||
        (request.kind === 'indexes' && kind === 'indexes' && schema === request.schema && table === request.table) ||
        (request.kind === 'routines' && kind === 'routines' && schema === request.schema) ||
        (request.kind === 'foreignKeys' && kind === 'foreignKeys' && schema === request.schema) ||
        (isSchemaObjectRequest(request) && kind === request.kind && schema === request.schema)
      if (below) this.cache.delete(key)
    }
  }

  private async open(connectionId: string, database?: string): Promise<Session> {
    if (this.disconnected.has(connectionId)) {
      throw new AppError('disconnected', 'The connection is disconnected.', { code: 'EDISCONNECTED' })
    }
    const config = await this.resolveConfig(connectionId)
    return this.connectSession({ ...config, database: database ?? config.database }, connectionId, true)
  }

  /** Opens the session, through the connection's SSH tunnel if it has one. */
  private async connectSession(config: ConnectionConfig, tunnelKey: string, saveHostKey: boolean): Promise<Session> {
    // Secrets from password managers are read on every connect and only kept in this copy (core/secrets.ts).
    config = await secrets.resolveConfig(config)
    const driver = await loadDriver(config.dialect)
    if (!config.ssh) return driver.connect(config)
    const { tunnel, release } = await this.acquireTunnel(tunnelKey, config, saveHostKey)
    try {
      const session = await driver.connect({
        ...config,
        host: '127.0.0.1',
        port: tunnel.port,
        // The server certificate is still issued for the original host name.
        sslServerName: config.sslServerName ?? config.host,
      })
      return releasing(session, release)
    } catch (e) {
      release()
      // A refused forward only shows up in the driver as a reset connection.
      throw tunnel.forwardError ?? e
    }
  }

  private async acquireTunnel(key: string, config: ConnectionConfig, saveHostKey: boolean) {
    let entry = this.tunnels.get(key)
    if (!entry) {
      const target = {
        host: config.host ?? 'localhost',
        port:
          config.port ??
          ((config.ssl && engines[config.dialect].defaultTlsPort) || engines[config.dialect].defaultPort!),
      }
      const created: { refs: number; tunnel: Promise<Tunnel> } = {
        refs: 0,
        tunnel: openTunnel(
          config,
          target,
          (fingerprint) => saveHostKey && void this.saveHostKey(key, fingerprint).catch(() => {}),
          () => this.tunnels.get(key) === created && this.tunnels.delete(key),
        ),
      }
      entry = created
      this.tunnels.set(key, created)
      created.tunnel.catch(() => this.tunnels.get(key) === created && this.tunnels.delete(key))
    }
    const used = entry
    used.refs++
    let released = false
    const release = () => {
      if (released) return
      released = true
      if (--used.refs > 0) return
      if (this.tunnels.get(key) === used) this.tunnels.delete(key)
      used.tunnel.then(
        (t) => t.close(),
        () => {},
      )
    }
    try {
      return { tunnel: await used.tunnel, release }
    } catch (e) {
      release()
      throw e
    }
  }

  private runMeta<T>(connectionId: string, database: string | undefined, fn: (s: Session) => Promise<T>): Promise<T> {
    const key = JSON.stringify([connectionId, database ?? null])
    let meta = this.meta.get(key)
    if (!meta) {
      const session = this.open(connectionId, database)
      meta = { connectionId, session, queue: Promise.resolve() }
      session.catch(() => this.meta.delete(key))
      this.meta.set(key, meta)
    }
    const { session } = meta
    const run = meta.queue.then(async () => {
      try {
        return await fn(await session)
      } catch (e) {
        if (CONNECTION_LOST.has((e as DbError).code ?? '') && this.meta.get(key)?.session === session) {
          this.meta.delete(key)
          session.then(
            (s) => s.close(),
            () => {},
          )
        }
        throw e
      }
    })
    meta.queue = run.catch(() => {})
    return run
  }
}
