// Transposed result for wide results with few rows: one row per column, one column per row
import type { ResultSet } from '../../core/types/index.ts'

/** Rows up to which a result can be transposed: each becomes a column of the grid. */
export const TRANSPOSE_LIMIT = 200

/** The first column holds the column names (headed `label`), then one column per row, headed by its number. */
export function transposeResult(set: ResultSet, label: string): ResultSet {
  return {
    columns: [{ name: label, type: '' }, ...set.rows.map((_, i) => ({ name: String(i + 1), type: '' }))],
    rows: set.columns.map((col, c) => [col.name, ...set.rows.map((row) => row[c] ?? null)]),
    truncated: false,
    ...(set.cut && { cut: set.cut.map((c) => ({ ...c, row: c.column, column: c.row + 1 })) }),
  }
}
