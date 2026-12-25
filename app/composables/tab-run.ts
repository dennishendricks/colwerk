// Run state of the open tabs, in memory next to the saved tab: results, plans, errors, exports and the transaction
import type { EffectScope } from 'vue'
import type { PlanFormat, QueryParams, QueryResult, ResultSet } from '#core'
import type { ExportProgress } from '~/utils/transfer-progress'
import type { QueryTab } from './tabs'

/** A script as it ran: with its bound variables, whose `${name}` uses are still in `sql`. */
export interface QuerySource {
  connectionId: string
  database?: string
  sql: string
  params?: QueryParams
}

/** A result set kept in the tab while new executions replace `result`. */
export interface PinnedResult {
  id: string
  set: ResultSet
  /** Script that produced `set`, whose `statement` points into it (for exporting the full result). */
  source: QuerySource
  executedAt: number
  durationMs: number
}

/** What a tab has run and is running; never saved, lost when the window reloads. */
export interface TabRun {
  running: boolean
  result?: QueryResult
  /** `result` was large and dropped while the tab was in the background (tab-panel.ts); the query can run again. */
  released?: boolean
  /** When `result` arrived (ms since epoch). */
  executedAt?: number
  /** Index of the result set shown (scripts can return several). */
  resultIndex: number
  pinned?: PinnedResult[]
  /** Pinned result shown instead of `result`, or next to it while `compare` is set. */
  viewPin?: string
  compare?: boolean
  /** Connection and script that produced `result` (for exporting the full result of one of its statements). */
  source?: QuerySource
  /**
   * Execution plan shown instead of `result` (cleared by the next execute and vice versa). With a `format` (Showplan
   * XML, JSON of PostgreSQL or MySQL) it is shown as a tree; `file`: the name of the .sqlplan file it was opened from.
   */
  plan?: { text: string; durationMs: number; executedAt: number; format?: PlanFormat; file?: string }
  /** Set while a download is being written; `cancelled` after the user aborted it. */
  exporting?: 'running' | 'cancelled'
  /** Progress of the running export, polled from the server. */
  exportProgress?: ExportProgress
  error?: string
  /** Document offset of the error in the editor, when the database reports it. */
  errorAt?: number
  /** Transaction left open in the tab's session by the last execute (unset when none or unknown). */
  transaction?: 'open' | 'failed'
}

// Keyed by tab id. Not reactive itself: an entry never changes for its tab, only its fields do.
const runs = new Map<string, TabRun>()
const scopes = new Map<string, EffectScope>()

/** The run state of the tab, created on first use. */
export function runOf(tab: Pick<QueryTab, 'id'>): TabRun {
  let run = runs.get(tab.id)
  if (!run) {
    // Cast: `reactive<TabRun>` would unwrap the recursive CellValue type endlessly.
    run = reactive({ running: false, resultIndex: 0 }) as TabRun
    runs.set(tab.id, run)
  }
  return run
}

/**
 * The tab's effect scope, for state that outlives the tab's panel (composables/tab-panel.ts, only the active tab's
 * panel is mounted); stopped as the tab leaves the window.
 */
export function tabScope(tab: Pick<QueryTab, 'id'>): EffectScope {
  let scope = scopes.get(tab.id)
  if (!scope) {
    scope = effectScope(true)
    scopes.set(tab.id, scope)
  }
  return scope
}

/** Forgets the run state of a tab that left the window. */
export function dropRun(id: string) {
  runs.delete(id)
  scopes.get(id)?.stop()
  scopes.delete(id)
}
