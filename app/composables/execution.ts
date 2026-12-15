// Running statements in a tab's server-side session: variables, results, plans, dry runs, grid edits, cancel and export
import type {
  CellValue,
  CutCell,
  ExportFormat,
  ParamType,
  PlanFormat,
  QueryParams,
  QueryResult,
  TransactionState,
} from '#core'
import { API_BODY_BYTES, MAX_LOADED_ROWS } from '~~/core/session/result-limits.ts'
import type { PlanWarning } from '~/utils/pre-execution'
import type { PinnedResult, QueryTab } from './tabs'

// Running statements in a tab's server-side session.

/** How a variable goes into the SQL: inserted as text (`sql`) or bound as a parameter of a type. */
export type VariableMode = 'sql' | ParamType

interface VariableInput {
  values: Record<string, string>
  modes: Record<string, VariableMode>
}

/** Open variables dialog (rendered by the tab's QueryPanel): resolves with the entries, `undefined` if cancelled. */
export const variablePrompt = ref<
  VariableInput & {
    tabId: string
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

export function useExecution() {
  const { t } = useNuxtApp().$i18n
  const { driverOf } = useConnections()
  const toast = useToast()

  /**
   * Asks for the values of the `${name}` variables in `sql` (prefilled from the tab's last ones) and substitutes those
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
    const input = await new Promise<VariableInput | undefined>((done) => {
      variablePrompt.value = {
        tabId: tab.id,
        names,
        values: Object.fromEntries(names.map((n) => [n, tab.variables?.[n] ?? ''])),
        modes: Object.fromEntries(names.map((n) => [n, tab.variableTypes?.[n] ?? 'sql'])),
        done,
      }
    })
    if (!input) return undefined
    const { values, modes } = input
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
    if (!tab.connectionId || !sql.trim() || tab.running || tab.exporting) return
    if (!offset) {
      const substituted = await withVariables(tab, sql)
      if (!substituted) return
      ;({ sql, offset, params } = substituted)
    }
    tab.running = true
    tab.error = undefined
    tab.errorAt = undefined
    tab.plan = undefined
    tab.released = undefined
    // The result belongs to the connection it was read from, even if the tab's connection changes meanwhile.
    const { connectionId, database } = tab
    try {
      // Raw: deep reactivity on up to 100k rows would wrap every row and cell in a proxy.
      tab.result = markRaw(
        await api<QueryResult>(`/api/tabs/${tab.id}/execute`, {
          method: 'POST',
          timeout: false,
          body: {
            connectionId,
            database,
            sql,
            params,
            rowLimit: tab.rowLimit,
            timeout: tab.timeout,
          },
        }),
      )
      // The last result set is usually the one a script is run for.
      tab.executedAt = Date.now()
      if (!tab.compare) tab.viewPin = undefined
      tab.resultIndex = Math.max(0, tab.result.resultSets.length - 1)
      tab.source = { connectionId, database, sql, params }
      tab.transaction = openTransaction(tab.result.transaction)
      if (tab.result.reconnected) {
        toast.add({
          title: t('query.reconnected'),
          description: t('query.reconnectedHint'),
          color: 'warning',
          icon: 'i-lucide-plug-zap',
        })
      }
    } catch (e) {
      tab.result = undefined
      tab.error = errorMessage(e)
      const position = (e as { data?: { data?: { position?: number } } }).data?.data?.position
      if (position !== undefined) tab.errorAt = from + offset(position)
      // A failed statement can leave the transaction open; the server sends the state along with the error.
      tab.transaction = openTransaction(
        (e as { data?: { data?: { transaction?: TransactionState } } }).data?.data?.transaction,
      )
    } finally {
      tab.running = false
    }
  }

  /**
   * Appends the next `rowLimit` rows to the current result set, up to MAX_LOADED_ROWS in all; its statement runs again
   * (see Workbench.loadMore).
   */
  async function loadMore(tab: QueryTab) {
    const { result, source, resultIndex } = tab
    const set = result?.resultSets[resultIndex]
    if (!result || !source || !set?.statement || tab.running || tab.exporting) return
    if (set.rows.length >= MAX_LOADED_ROWS) return
    tab.running = true
    try {
      const { rows, truncated, cut } = await api<{ rows: CellValue[][]; truncated: boolean; cut?: CutCell[] }>(
        `/api/tabs/${tab.id}/load-more`,
        {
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
          },
        },
      )
      // Appended in place instead of copying the loaded rows (a pin of this set holds a copy, see pinResult).
      for (const row of rows) set.rows.push(row)
      const resultSets = [...result.resultSets]
      resultSets[resultIndex] = { ...set, truncated, ...(cut && { cut: [...(set.cut ?? []), ...cut] }) }
      tab.result = markRaw({ ...result, resultSets })
    } finally {
      tab.running = false
    }
  }

  /**
   * `analyze` executes the statement; the server only accepts it for read-only statements. `substituted`: `sql` has
   * been through `withVariables` already, with these bound variables.
   */
  async function explain(tab: QueryTab, sql: string, analyze = false, substituted?: { params?: QueryParams }) {
    if (!tab.connectionId || !sql.trim() || tab.running || tab.exporting) return
    let params = substituted?.params
    if (!substituted) {
      const s = await withVariables(tab, sql)
      if (!s) return
      ;({ sql, params } = s)
    }
    tab.running = true
    tab.error = undefined
    tab.errorAt = undefined
    tab.result = undefined
    tab.source = undefined
    tab.plan = undefined
    tab.viewPin = undefined
    tab.compare = false
    try {
      const { plan, durationMs, format } = await api<{ plan: string; durationMs: number; format?: PlanFormat }>(
        `/api/tabs/${tab.id}/explain`,
        {
          method: 'POST',
          timeout: false,
          body: { connectionId: tab.connectionId, database: tab.database, sql, params, analyze, timeout: tab.timeout },
        },
      )
      tab.plan = { text: plan, durationMs, executedAt: Date.now(), format }
    } catch (e) {
      tab.error = errorMessage(e)
    } finally {
      tab.running = false
    }
  }

  /** Runs one DML statement in a transaction of its own that is always rolled back; resolves with the affected rows (null: not reported). */
  async function dryRun(tab: QueryTab, sql: string, params?: QueryParams): Promise<number | null> {
    if (tab.running) throw new Error(t('errors.busy'))
    tab.running = true
    tab.error = undefined
    try {
      const { affectedRows } = await api<{ affectedRows: number | null }>(`/api/tabs/${tab.id}/dry-run`, {
        method: 'POST',
        timeout: false,
        body: { connectionId: tab.connectionId, database: tab.database, sql, params, timeout: tab.timeout },
      })
      return affectedRows
    } finally {
      tab.running = false
    }
  }

  /** Plan check before running; never fails: no warnings when the check is not possible. */
  async function planWarnings(tab: QueryTab, sql: string, params?: QueryParams): Promise<PlanWarning[]> {
    const { warnings } = await api<{ warnings: PlanWarning[] }>(`/api/tabs/${tab.id}/plan-check`, {
      method: 'POST',
      body: { connectionId: tab.connectionId, database: tab.database, sql, params },
    }).catch(() => ({ warnings: [] }))
    return warnings
  }

  /** Saves grid edits (see Workbench.applyEdits); resolves with the affected rows. */
  async function applyEdits(tab: QueryTab, statements: string[]): Promise<number> {
    const { affectedRows } = await api<{ affectedRows: number }>(`/api/tabs/${tab.id}/edit`, {
      method: 'POST',
      timeout: false,
      body: {
        connectionId: tab.source!.connectionId,
        database: tab.source!.database,
        statements,
        timeout: tab.timeout,
      },
    })
    return affectedRows
  }

  async function cancel(tab: QueryTab) {
    if (tab.exporting) tab.exporting = 'cancelled'
    await api(`/api/tabs/${tab.id}/cancel`, { method: 'POST' }).catch((e) => {
      tab.error = errorMessage(e)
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
  ): Promise<{ path: string; masked: string[] } | undefined> {
    const shown = pin?.set ?? tab.result?.resultSets[tab.resultIndex]
    const source = pin?.source ?? tab.source
    tab.exporting = 'running'
    try {
      const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')
      const path = await fileDialog('save', t('dialog.save'), `export-${stamp}.${extensions[format]}`)
      // Widened: `cancel()` changes it while this call is waiting.
      if (!path || (tab.exporting as QueryTab['exporting']) === 'cancelled') return undefined
      const { statement } = shown ?? {}
      const sql = source && statement ? source.sql.slice(statement.from, statement.to) : undefined
      const common = {
        format,
        path,
        connectionId: source?.connectionId,
        insert: format === 'insert' ? insert : undefined,
        mask,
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
      const { masked } = await api<{ masked: string[] }>(`/api/tabs/${tab.id}/export`, {
        method: 'POST',
        body,
        timeout: false,
      })
      return { path, masked }
    } catch (e) {
      if ((tab.exporting as QueryTab['exporting']) === 'cancelled') return undefined
      throw e
    } finally {
      tab.exporting = undefined
    }
  }

  const canRerun = (connectionId: string, sql: string) =>
    isReadOnlyStatement(sql, sqlDialect(driverOf(connectionId)?.dialect ?? 'postgres'))

  /** The full value of a cut cell of the tab's results (core/session/result-limits.ts). */
  async function fullValue(tab: QueryTab, cell: CutCell): Promise<CellValue> {
    const { value } = await api<{ value: CellValue }>(`/api/tabs/${tab.id}/cell?key=${cell.key}`)
    return value
  }

  return { run, loadMore, fullValue, explain, dryRun, planWarnings, applyEdits, withVariables, cancel, exportResult }
}
