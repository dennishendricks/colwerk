// Running statements in a tab's server-side session: variables, results, plans, dry runs, grid edits, cancel and export
import type { CellValue, CutCell, ExportFormat, ParamType, QueryParams, StatementBody, TransactionState } from '#core'
import { API_BODY_BYTES, MAX_LOADED_ROWS } from '~~/core/session/result-limits.ts'
import { type Compression, compressions, isCompressible } from '~~/core/transfer/file-formats.ts'
import type { PlanWarning } from '~/utils/pre-execution'
import type { RunOutcome } from './run-notify'
import { type PinnedResult, runOf, type TabRun } from './tab-run'
import type { QueryTab } from './tabs'

// Running statements in a tab's server-side session.

/** How a variable goes into the SQL: inserted as text (`sql`) or bound as a parameter of a type. */
export type VariableMode = 'sql' | ParamType

interface VariableInput {
  values: Record<string, string>
  modes: Record<string, VariableMode>
  /** Store the values with the tab's connection, as defaults of all its tabs; otherwise only this run uses them. */
  save: boolean
}

/** Open variables dialog (VariablesModal in app.vue): resolves with the entries, `undefined` if cancelled. */
export const variablePrompt = ref<
  VariableInput & {
    names: string[]
    done: (input?: VariableInput) => void
  }
>()

// Not taken from core/transfer/export/, which pulls in `node:fs`.
const extensions: Record<ExportFormat, string> = {
  csv: 'csv',
  parquet: 'parquet',
  xlsx: 'xlsx',
  json: 'json',
  ndjson: 'ndjson',
  markdown: 'md',
  insert: 'sql',
}

const openTransaction = (state?: TransactionState) => (state === 'idle' ? undefined : state)

// Tabs whose running statement the user cancelled, so its error counts as cancelled (notifyFinished).
const cancelling = new Set<string>()

export function useExecution() {
  const { t } = useNuxtApp().$i18n
  const { driverOf, dialectOf, connectionOf, connections } = useConnections()
  const toast = useToast()

  /** Stores the values with the connection, in the background: a failure is shown but does not stop the run. */
  async function saveVariables(
    connectionId: string,
    names: string[],
    values: Record<string, string>,
    modes: Record<string, VariableMode>,
  ) {
    const variables = Object.fromEntries(
      names.map((n) => [n, modes[n] === 'sql' ? { value: values[n]! } : { value: values[n]!, type: modes[n] }]),
    )
    try {
      const saved = await api(`/api/connections/${connectionId}/variables`, { method: 'POST', body: { variables } })
      connections.value = connections.value.map((c) => (c.id === saved.id ? saved : c))
    } catch (e) {
      toastError(t('query.variablesSaveFailed'), e)
    }
  }

  /**
   * Asks for the values of the `${name}` variables in `sql` (prefilled from those stored with the connection, otherwise
   * the tab's last ones) and substitutes those
   * inserted as SQL text. Bound ones stay in the SQL and come as `params` (their uses inside a string literal are
   * substituted, as text there). `offset` maps a position in the substituted SQL back to `sql`; `undefined`: cancelled.
   */
  async function withVariables(
    tab: QueryTab,
    sql: string,
  ): Promise<{ sql: string; offset: (position: number) => number; params?: QueryParams } | undefined> {
    const dialect = driverOf(tab.connectionId)?.dialect
    const uses = dialect ? findVariables(sql, sqlDialect(dialect)) : []
    if (!uses.length) return { sql, offset: (position: number) => position }
    // The dialog is already open for another run, which still waits for it.
    if (variablePrompt.value) return undefined
    const names = variableNames(uses)
    const connectionId = tab.connectionId!
    // Stored values come first, so a run with values for this run only goes back to them; then the tab's own.
    const stored = connectionOf(connectionId)?.variables ?? {}
    const input = await new Promise<VariableInput | undefined>((done) => {
      variablePrompt.value = {
        names,
        values: Object.fromEntries(names.map((n) => [n, stored[n]?.value ?? tab.variables?.[n] ?? ''])),
        modes: Object.fromEntries(
          names.map((n) => [n, stored[n] ? (stored[n].type ?? 'sql') : (tab.variableTypes?.[n] ?? 'sql')]),
        ),
        save: true,
        done,
      }
    })
    if (!input) return undefined
    const { values, modes } = input
    if (input.save) void saveVariables(connectionId, names, values, modes)
    tab.variables = { ...tab.variables, ...values }
    const types = Object.entries({ ...tab.variableTypes, ...modes }).filter(([, mode]) => mode !== 'sql')
    tab.variableTypes = types.length ? (Object.fromEntries(types) as Record<string, ParamType>) : undefined
    const inserted = uses.filter((u) => u.quoted || modes[u.name] === 'sql')
    // An empty value binds NULL.
    const bound = names.filter((n) => modes[n] !== 'sql' && uses.some((u) => u.name === n && !u.quoted))
    return {
      sql: substituteVariables(sql, inserted, values),
      offset: (position: number) => originalOffset(inserted, values, position),
      params: bound.length
        ? Object.fromEntries(bound.map((n) => [n, { type: modes[n] as ParamType, value: values[n] || null }]))
        : undefined,
    }
  }

  /**
   * `from`: document offset where `sql` starts in the editor, to place the error position.
   * `offset`: `sql` is already substituted (see `withVariables`) and `offset` maps its positions back; `params` are
   * then its bound variables.
   */
  async function run(
    tab: QueryTab,
    sql: string,
    from = 0,
    offset?: (position: number) => number,
    params?: QueryParams,
  ) {
    const state = runOf(tab)
    if (!tab.connectionId || !sql.trim() || state.running || state.exporting) return
    if (!offset) {
      const substituted = await withVariables(tab, sql)
      if (!substituted) return
      ;({ sql, offset, params } = substituted)
    }
    state.running = true
    state.error = undefined
    state.errorAt = undefined
    state.plan = undefined
    state.released = undefined
    cancelling.delete(tab.id)
    const started = Date.now()
    // The result belongs to the connection it was read from, even if the tab's connection changes meanwhile.
    const { connectionId, database } = tab
    try {
      // Raw: deep reactivity on up to 100k rows would wrap every row and cell in a proxy.
      state.result = markRaw(
        await api(`/api/tabs/${tab.id}/execute`, {
          method: 'POST',
          timeout: false,
          body: {
            connectionId,
            database,
            sql,
            params,
            rowLimit: tab.rowLimit,
            timeout: tab.timeout,
          } satisfies StatementBody,
        }),
      )
      // The last result set is usually the one a script is run for.
      state.executedAt = Date.now()
      if (!state.compare) state.viewPin = undefined
      state.resultIndex = Math.max(0, state.result.resultSets.length - 1)
      state.source = { connectionId, database, sql, params }
      state.transaction = openTransaction(state.result.transaction)
      if (state.result.reconnected) {
        toast.add({
          title: t('query.reconnected'),
          description: t('query.reconnectedHint'),
          color: 'warning',
          icon: 'i-lucide-plug-zap',
        })
      }
    } catch (e) {
      state.result = undefined
      state.error = errorMessage(e)
      const position = (e as { data?: { data?: { position?: number } } }).data?.data?.position
      if (position !== undefined) state.errorAt = from + offset(position)
      // A failed statement can leave the transaction open; the server sends the state along with the error.
      state.transaction = openTransaction(
        (e as { data?: { data?: { transaction?: TransactionState } } }).data?.data?.transaction,
      )
    } finally {
      state.running = false
      const outcome = !state.error ? 'success' : cancelling.has(tab.id) ? 'cancelled' : 'error'
      cancelling.delete(tab.id)
      void notifyFinished(tab, 'query', outcome, Date.now() - started)
    }
  }

  /**
   * Appends the next `rowLimit` rows to the current result set, up to MAX_LOADED_ROWS in all; its statement runs again
   * (see Workbench.loadMore).
   */
  async function loadMore(tab: QueryTab) {
    const state = runOf(tab)
    const { result, source, resultIndex } = state
    const set = result?.resultSets[resultIndex]
    if (!result || !source || !set?.statement || state.running || state.exporting) return
    if (set.rows.length >= MAX_LOADED_ROWS) return
    state.running = true
    try {
      const { rows, truncated, cut } = await api(`/api/tabs/${tab.id}/load-more`, {
        method: 'POST',
        timeout: false,
        body: {
          connectionId: source.connectionId,
          database: source.database,
          sql: source.sql.slice(set.statement.from, set.statement.to),
          params: source.params,
          offset: set.rows.length,
          rowLimit: Math.min(tab.rowLimit, MAX_LOADED_ROWS - set.rows.length),
          timeout: tab.timeout,
        } satisfies StatementBody & { offset: number },
      })
      // Appended in place instead of copying the loaded rows (a pin of this set holds a copy, see pinResult).
      for (const row of rows) set.rows.push(row)
      const resultSets = [...result.resultSets]
      resultSets[resultIndex] = { ...set, truncated, ...(cut && { cut: [...(set.cut ?? []), ...cut] }) }
      state.result = markRaw({ ...result, resultSets })
    } finally {
      state.running = false
    }
  }

  /**
   * `analyze` executes the statement; the server only accepts it for read-only statements. `substituted`: `sql` has
   * been through `withVariables` already, with these bound variables.
   */
  async function explain(tab: QueryTab, sql: string, analyze = false, substituted?: { params?: QueryParams }) {
    const state = runOf(tab)
    if (!tab.connectionId || !sql.trim() || state.running || state.exporting) return
    let params = substituted?.params
    if (!substituted) {
      const s = await withVariables(tab, sql)
      if (!s) return
      ;({ sql, params } = s)
    }
    state.running = true
    state.error = undefined
    state.errorAt = undefined
    state.result = undefined
    state.source = undefined
    state.plan = undefined
    state.viewPin = undefined
    state.compare = false
    try {
      const { plan, durationMs, format } = await api(`/api/tabs/${tab.id}/explain`, {
        method: 'POST',
        timeout: false,
        body: {
          connectionId: tab.connectionId,
          database: tab.database,
          sql,
          params,
          analyze,
          timeout: tab.timeout,
        } satisfies StatementBody & { analyze: boolean },
      })
      state.plan = { text: plan, durationMs, executedAt: Date.now(), format }
    } catch (e) {
      state.error = errorMessage(e)
    } finally {
      state.running = false
    }
  }

  /** Runs one DML statement in a transaction of its own that is always rolled back; resolves with the affected rows (null: not reported). */
  async function dryRun(tab: QueryTab, sql: string, params?: QueryParams): Promise<number | null> {
    const state = runOf(tab)
    if (state.running) throw new Error(t('errors.busy'))
    state.running = true
    state.error = undefined
    try {
      const { affectedRows } = await api(`/api/tabs/${tab.id}/dry-run`, {
        method: 'POST',
        timeout: false,
        body: { connectionId: tab.connectionId, database: tab.database, sql, params, timeout: tab.timeout },
      })
      return affectedRows
    } finally {
      state.running = false
    }
  }

  /** Plan check before running; never fails: no warnings when the check is not possible. */
  async function planWarnings(tab: QueryTab, sql: string, params?: QueryParams): Promise<PlanWarning[]> {
    const { warnings } = await api(`/api/tabs/${tab.id}/plan-check`, {
      method: 'POST',
      body: { connectionId: tab.connectionId, database: tab.database, sql, params },
    }).catch(() => ({ warnings: [] }))
    return warnings
  }

  /** Saves grid edits (see applyEdits in core/session/writes.ts); resolves with the affected rows. */
  async function applyEdits(tab: QueryTab, statements: string[]): Promise<number> {
    const state = runOf(tab)
    const { affectedRows } = await api(`/api/tabs/${tab.id}/edit`, {
      method: 'POST',
      timeout: false,
      body: {
        connectionId: state.source!.connectionId,
        database: state.source!.database,
        statements,
        timeout: tab.timeout,
      },
    })
    return affectedRows
  }

  async function cancel(tab: QueryTab) {
    const state = runOf(tab)
    if (state.exporting) state.exporting = 'cancelled'
    if (state.running) cancelling.add(tab.id)
    await api(`/api/tabs/${tab.id}/cancel`, { method: 'POST' }).catch((e) => {
      state.error = errorMessage(e)
    })
  }

  /**
   * Asks for the target file in a native dialog, then the server writes it.
   * `full`: runs the statement again without row limit; otherwise exports the rows of the result set shown.
   * Resolves with the path once the file is written completely, with `undefined` if the user cancelled.
   * `pin`: exports this pinned result instead of the current one (with its own source for the full result).
   */
  async function exportResult(
    tab: QueryTab,
    format: ExportFormat,
    full: boolean,
    pin?: PinnedResult,
    insert?: { table: string[]; batchSize: number },
    mask = false,
    compression?: Compression,
  ): Promise<{ path: string; masked: string[] } | undefined> {
    const state = runOf(tab)
    const shown = pin?.set ?? state.result?.resultSets[state.resultIndex]
    const source = pin?.source ?? state.source
    state.exporting = 'running'
    // Set once the file is chosen: the time in the dialog does not count (notifyFinished).
    let started: number | undefined
    let outcome: RunOutcome = 'error'
    let poll: ReturnType<typeof setInterval> | undefined
    try {
      const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')
      if (!isCompressible(format)) compression = undefined
      const extension = extensions[format] + (compression ? `.${compressions[compression]}` : '')
      const path = await fileDialog('save', t('dialog.save'), `export-${stamp}.${extension}`)
      // Widened: `cancel()` changes it while this call is waiting.
      if (!path || (state.exporting as TabRun['exporting']) === 'cancelled') return undefined
      started = Date.now()
      const { statement } = shown ?? {}
      const sql = source && statement ? source.sql.slice(statement.from, statement.to) : undefined
      const common = {
        format,
        path,
        connectionId: source?.connectionId,
        insert: format === 'insert' ? insert : undefined,
        mask,
        compression,
      }
      const rerun = source && sql ? { ...common, database: source.database, sql, params: source.params } : undefined
      let body: object | undefined = full ? rerun : undefined
      if (!body) {
        // Cut cells are written with the full values the server kept.
        const cut = shown?.cut?.map(({ row, column, key }) => ({ row, column, key }))
        body = { ...common, columns: shown?.columns, rows: shown?.rows, cut }
        // Too many rows to send (half the limit, as characters can take more bytes): the shown rows are the first ones
        // of the statement, unsorted and unfiltered, so the server reads them again.
        if (rerun && canRerun(rerun.connectionId!, rerun.sql) && JSON.stringify(body).length > API_BODY_BYTES / 2) {
          body = { ...rerun, limit: shown?.rows.length }
        }
      }
      poll = setInterval(async () => {
        // Fails while the export has not started yet or has just finished.
        const progress = await api(`/api/tabs/${tab.id}/export`).catch(() => undefined)
        if (progress && poll) state.exportProgress = progress
      }, 500)
      const { masked } = await api(`/api/tabs/${tab.id}/export`, {
        method: 'POST',
        body,
        timeout: false,
      })
      outcome = 'success'
      return { path, masked }
    } catch (e) {
      if ((state.exporting as TabRun['exporting']) === 'cancelled') {
        outcome = 'cancelled'
        return undefined
      }
      throw e
    } finally {
      clearInterval(poll)
      poll = undefined
      state.exporting = undefined
      state.exportProgress = undefined
      if (started !== undefined) void notifyFinished(tab, 'export', outcome, Date.now() - started)
    }
  }

  const canRerun = (connectionId: string, sql: string) => isReadOnlyStatement(sql, dialectOf(connectionId))

  /** The full value of a cut cell of the tab's results (core/session/result-limits.ts). */
  async function fullValue(tab: QueryTab, cell: CutCell): Promise<CellValue> {
    const { value } = await api(`/api/tabs/${tab.id}/cell?key=${cell.key}`)
    return value
  }

  return { run, loadMore, fullValue, explain, dryRun, planWarnings, applyEdits, withVariables, cancel, exportResult }
}
