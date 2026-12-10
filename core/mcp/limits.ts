// Size limits of the answers to MCP clients: long cells are cut, rows past the limit of an answer are left out
import type { CellValue } from '../types/index.ts'

/** Characters of one cell (strings; other values as JSON). */
export const MCP_CELL_CHARS = 100_000
/** Characters of the rows of one answer, as JSON. */
export const MCP_ANSWER_CHARS = 1_000_000

/**
 * The rows within the limits: a longer cell becomes its start and a note how much was cut; once the rows reach
 * MCP_ANSWER_CHARS, the rest is left out (`dropped`). Measured on the JSON text, so a cell of escaped characters may
 * take more.
 */
export function limitRows(rows: CellValue[][]): { rows: CellValue[][]; dropped: boolean } {
  const limited: CellValue[][] = []
  let size = 0
  for (const row of rows) {
    const cells = row.map(limitCell)
    size += JSON.stringify(cells).length
    if (size > MCP_ANSWER_CHARS && limited.length) return { rows: limited, dropped: true }
    limited.push(cells)
  }
  return { rows: limited, dropped: false }
}

function limitCell(value: CellValue): CellValue {
  const text =
    typeof value === 'string' ? value : value !== null && typeof value === 'object' ? JSON.stringify(value) : ''
  if (text.length <= MCP_CELL_CHARS) return value
  return `${text.slice(0, MCP_CELL_CHARS)}… [cut, ${text.length} characters in all]`
}
