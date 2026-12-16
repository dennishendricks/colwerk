// Statements that write beside a tab's own session, in a session of their own: dry runs and saved grid edits
import { dialectRuntimes } from '../../engines/drivers.ts'
import { sqlDialects } from '../../engines/index.ts'
import { dmlKind, dryRunDialects } from '../sql/dml.ts'
import type { QueryParams } from '../sql/params.ts'
import { AppError, type DbError } from '../types/index.ts'
import { connectionFor, type SessionKey } from './session-key.ts'
import { editDialects, saveEdits } from './table-edit.ts'
import { CONNECTION_LOST, withTimeout } from './utils.ts'
import type { Workbench } from './workbench.ts'

/**
 * Runs exactly one INSERT, UPDATE, DELETE or MERGE as `begin; <statement>; rollback` and reports the affected rows
 * (null: not reported). It gets a session of its own (purpose `dry`), so the tab's transaction is untouched (MySQL's
 * `start transaction` would commit it); the tab's temporary tables and `SET` options are not visible to it.
 */
export async function dryRun(
  wb: Workbench,
  key: SessionKey,
  sql: string,
  timeoutSeconds: number,
  params?: QueryParams,
): Promise<{ affectedRows: number | null; durationMs: number }> {
  const { dialect } = await connectionFor(wb, key, {
    writes: { key: 'dryRunReadOnly', message: 'The connection is read-only.' },
    dialects: dryRunDialects,
    unsupported: { key: 'dryRunUnsupported', message: 'A dry run is not available for this database.' },
  })
  const statement = sql.trim()
  if (!dmlKind(statement, dialect)) {
    throw new AppError(
      'dryRunStatement',
      'A dry run is only available for a single INSERT, UPDATE, DELETE or MERGE statement.',
    )
  }
  return wb.runOnce({ ...key, purpose: 'dry' }, async (s) => {
    const d = sqlDialects[dialect]
    await dialectRuntimes[dialect].checkDryRun?.(s, statement)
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
 * Saves grid edits: the statements run in one transaction in a session of their own (purpose `edit`), so the tab's
 * own transaction is never committed or rolled back. A statement that changes no row (changed or deleted meanwhile)
 * rolls back all.
 */
export async function applyEdits(
  wb: Workbench,
  key: SessionKey,
  statements: string[],
  timeoutSeconds: number,
): Promise<{ affectedRows: number; durationMs: number }> {
  const { dialect } = await connectionFor(wb, key, {
    writes: { key: 'editReadOnly', message: 'The connection is read-only.' },
    dialects: editDialects,
    unsupported: { key: 'editUnsupported', message: 'Editing is not available for this database.' },
  })
  return wb.runOnce({ ...key, purpose: 'edit' }, (s) => saveEdits(s, dialect, statements, timeoutSeconds))
}
