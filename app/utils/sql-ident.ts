// Identifiers as written in SQL: plain where possible, otherwise quoted by the dialect
import { quoteIdent } from '../../core/sql/literals.ts'
import { sqlDialects } from '../../engines/index.ts'
import type { SplitDialect } from './sql-split.ts'

// The quoting lives in core (generated statements need it too); re-exported for the app's auto-imports.
export { quoteIdent }

/** The identifier as written in SQL: plain where that means the same name, otherwise quoted. */
export function identifier(dialect: SplitDialect, name: string): string {
  return sqlDialects[dialect].plainIdent.test(name) ? name : quoteIdent(dialect, name)
}
