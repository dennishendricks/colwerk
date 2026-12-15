// Size limits of MCP answers: long cells and texts are cut, rows and list entries past the limit of an answer left out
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

/** Entries of one listing (tables, relations, routines, schemas); past it the answer says `complete: false`. */
export const MCP_LIST_ITEMS = 1_000
/** Tables whose columns the schema resource describes; larger schemas are described in part. */
export const MCP_SCHEMA_TABLES = 500

/** The first entries of a listing within MCP_LIST_ITEMS and MCP_ANSWER_CHARS (as JSON); the first always stays. */
export function limitList<T>(items: T[]): { items: T[]; complete: boolean } {
  const limited: T[] = []
  let size = 0
  for (const item of items.slice(0, MCP_LIST_ITEMS)) {
    size += JSON.stringify(item).length
    if (size > MCP_ANSWER_CHARS && limited.length) return { items: limited, complete: false }
    limited.push(item)
  }
  return { items: limited, complete: limited.length === items.length }
}

/** `text` cut to MCP_ANSWER_CHARS characters, with a note how much was cut. */
export function limitText(text: string): { text: string; complete: boolean } {
  if (text.length <= MCP_ANSWER_CHARS) return { text, complete: true }
  return { text: `${text.slice(0, MCP_ANSWER_CHARS)}\n… [cut, ${text.length} characters in all]`, complete: false }
}
