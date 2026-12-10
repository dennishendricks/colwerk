// SQL text of identifiers and values in a dialect, for generated statements (INSERT export, data import). Values
// follow the unified value model (see `CellValue`); `type` is the column's type name as the driver reports it and
// decides whether a numeric, hex or timestamp string becomes a number, binary or timestamp literal. The dialects
// (engines/<name>/dialect.ts) define the literals; these functions take the dialect's name.
import { insertRows, literal, qualified } from '../engine/dialect.ts'
import { type SplitDialect, sqlDialects } from '../../engines/index.ts'
import type { CellValue } from '../types/index.ts'

/** Quoted identifier; always quoted, so reserved words and any case survive. */
export const quoteIdent = (dialect: SplitDialect, name: string) => sqlDialects[dialect].quoteIdent(name)

/** `schema.table` (any number of parts), each part quoted. */
export const qualifiedName = (dialect: SplitDialect, parts: string[]) => qualified(sqlDialects[dialect], parts)

export const stringLiteral = (dialect: SplitDialect, value: string) => sqlDialects[dialect].stringLiteral(value)

/** Literal of `value` for a column of `type` (empty: unknown type, numbers and binary stay strings). */
export const sqlLiteral = (dialect: SplitDialect, value: CellValue, type = '') =>
  literal(sqlDialects[dialect], value, type)

/** Rows a single INSERT … VALUES may hold. */
export const maxInsertRows = (dialect: SplitDialect) => sqlDialects[dialect].maxInsertRows

/** One INSERT of `rows`, whose values are in the order of `columns`; without trailing semicolon. */
export const insertSql = (
  dialect: SplitDialect,
  table: string[],
  columns: { name: string; type: string }[],
  rows: CellValue[][],
) => insertRows(sqlDialects[dialect], table, columns, rows)
