// Errors of statements: from the database (DbError) or raised by Colwerk itself with a UI text (AppError)
import type { TransactionState } from './results.ts'

export class DbError extends Error {
  /** Transaction state after a failed `execute`, set by the workbench. */
  transaction?: TransactionState

  /** `position`: 0-based character offset of the error in the SQL passed to `Session.execute`, if the database reports it. */
  constructor(
    message: string,
    readonly code?: string,
    public position?: number,
  ) {
    super(message)
    this.name = 'DbError'
  }
}

/**
 * A DbError raised by Colwerk itself rather than the database. `key` names its text in the UI's locale files
 * (`errors.<key>`, filled with `params`); `message` stays English for logs, the history and MCP clients.
 */
export class AppError extends DbError {
  readonly params?: Record<string, string | number>

  constructor(
    readonly key: string,
    message: string,
    options: { code?: string; params?: Record<string, string | number> } = {},
  ) {
    super(message, options.code)
    this.params = options.params
  }
}
