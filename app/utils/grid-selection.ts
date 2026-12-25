// Pure helpers of the grid's range selection: TSV for copying to and pasting from spreadsheets, Count/Sum/Average.
import type { CellValue } from '../../core/types/index.ts'
import { cellText } from '../../core/values/model.ts'

/** Tab-separated rows as spreadsheets copy them: NULL is empty, fields with tabs or line breaks or a leading quote are quoted. */
export const toTsv = (rows: CellValue[][]) =>
  rows
    .map((cells) =>
      cells
        .map((v) => {
          const text = v === null ? '' : cellText(v)
          return /[\t\r\n]|^"/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
        })
        .join('\t'),
    )
    .join('\n')

const escapeHtml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

/**
 * The rows as an HTML table with the column names as header, for apps that paste formatted text; `nullText` is what the
 * grid shows for NULL.
 */
export function toHtmlTable(names: string[], rows: CellValue[][], nullText: string): string {
  // A line break starts a new row in Excel unless it is told to stay in the cell.
  const cell = (text: string) => escapeHtml(text).replace(/\r\n|\r|\n/g, '<br style="mso-data-placement:same-cell">')
  const head = names.map((name) => `<th>${cell(name)}</th>`).join('')
  const body = rows
    .map((row) => `<tr>${row.map((v) => `<td>${cell(v === null ? nullText : cellText(v))}</td>`).join('')}</tr>`)
    .join('')
  return `<meta charset="utf-8"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`
}

/** Rows of tab-separated text as spreadsheets copy it; quoted fields may contain tabs, line breaks and `""`. */
export function parseTsv(text: string): string[][] {
  const rows: string[][] = [[]]
  let field = ''
  let quoted = false
  const end = () => {
    rows.at(-1)!.push(field)
    field = ''
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quoted) {
      if (c !== '"') field += c
      else if (text[i + 1] === '"') field += text[i++]
      else quoted = false
    } else if (c === '"' && !field) quoted = true
    else if (c === '\t') end()
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      end()
      rows.push([])
    } else field += c
  }
  end()
  // Spreadsheets end the last row with a line break, too.
  if (rows.length > 1 && rows.at(-1)!.length === 1 && rows.at(-1)![0] === '') rows.pop()
  return rows
}

const NUMERIC = /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i
const DECIMAL = /^(-?\d+)(?:\.(\d+))?$/

/**
 * Count of the non-NULL values; Sum and Average of the numeric ones. Integers and decimals (BIGINT and DECIMAL arrive
 * as strings) are summed exactly as scaled BigInts, other numbers as floats. `sum` is a decimal string.
 */
export function rangeStats(values: CellValue[]): { count: number; sum?: string; average?: number } {
  const count = values.filter((v) => v !== null).length
  const nums = values.filter(
    (v): v is number | string => typeof v === 'number' || (typeof v === 'string' && NUMERIC.test(v)),
  )
  if (!nums.length) return { count }
  const texts = nums.map(String)
  if (!nums.every((v, i) => (typeof v === 'number' ? Number.isSafeInteger(v) : DECIMAL.test(texts[i]!)))) {
    const sum = nums.reduce<number>((s, v) => s + Number(v), 0)
    return { count, sum: String(sum), average: sum / nums.length }
  }
  const parts = texts.map((t) => DECIMAL.exec(t)!)
  const scale = Math.max(...parts.map((m) => m[2]?.length ?? 0))
  const total = parts.reduce((s, m) => s + BigInt(m[1]! + (m[2] ?? '').padEnd(scale, '0')), 0n)
  const digits = (total < 0n ? -total : total).toString().padStart(scale + 1, '0')
  const sum = `${total < 0n ? '-' : ''}${scale ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}` : digits}`
  return { count, sum, average: Number(sum) / nums.length }
}
