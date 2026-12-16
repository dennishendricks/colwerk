// Mapping of catalog query rows shared by the drivers: lists aggregated into newline-separated text, references
import type { ColumnInfo } from '../types/index.ts'

/** A list the catalog query joined with newlines (e.g. `string_agg(…, chr(10))`); empty for null or ''. */
export const lines = (value: unknown): string[] => (value ? String(value).split('\n') : [])

/** The referenced column of a foreign key, given as `schema`, `table` and `column` joined with newlines. */
export function reference(value: unknown): ColumnInfo['references'] {
  const [schema, table, column] = lines(value)
  return schema && table && column ? { schema, table, column } : undefined
}
