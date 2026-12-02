// Function names and signatures for the editor's completion, common and per dialect
import { editorDialects, type SqlFunction } from '../../engines/editor.ts'
import type { SplitDialect } from './sql-split.ts'

export type { SqlFunction }

// Available in every dialect.
const COMMON: SqlFunction[] = [
  ['count', 'expr'],
  ['sum', 'expr'],
  ['avg', 'expr'],
  ['min', 'expr'],
  ['max', 'expr'],
  ['coalesce', 'a, b, …'],
  ['nullif', 'a, b'],
  ['abs', 'x'],
  ['round', 'x, digits'],
  ['upper', 's'],
  ['lower', 's'],
  ['replace', 's, from, to'],
  ['trim', 's'],
  ['ltrim', 's'],
  ['rtrim', 's'],
]

/** Built-in functions per SQL dialect (lakehouses use DuckDB's), as `name(args)`; ClickHouse's names are case-sensitive. */
export const SQL_FUNCTIONS = Object.fromEntries(
  Object.entries(editorDialects).map(([d, editor]) => [d, [...COMMON, ...editor.functions]]),
) as Record<SplitDialect, SqlFunction[]>
