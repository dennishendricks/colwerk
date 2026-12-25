// COPY statements that write a query's result to a CSV or Parquet file without passing its rows through JavaScript
//
// The files are the ones core/transfer/export writes from the values of ./vectors.ts: the values are turned into the
// same text or type in SQL. `copySql` is undefined for results with a type that has no such SQL here (nested types,
// intervals, …) and for options DuckDB cannot write; the rows are then streamed.
import type { FileTarget, ResultColumn } from '../../core/types/index.ts'
import { csvLine, uniqueNames } from '../../core/values/model.ts'
import { duckdbSql } from './dialect.ts'

const { quoteIdent, stringLiteral } = duckdbSql

/** Types whose cast to text is the value's text in the unified value model. */
const PLAIN =
  /^(?:BOOLEAN|U?(?:TINY|SMALL|BIG|HUGE)?INT|U?INTEGER|DECIMAL\(.*\)|VARCHAR|JSON|ENUM\(.*\)|UUID|BIT|DATE|TIME|TIME_NS)$/s

/** `2024-01-02 03:04:05` with `T`; the era, which DuckDB writes after the date, goes to the end. */
const isoTimestamp = (text: string, zone = '') =>
  `case when contains(${text}, '(BC)')
    then regexp_replace(${text}, '^(\\S+) \\(BC\\) (.*)$', '\\1T\\2${zone} (BC)')
    else replace(${text}, ' ', 'T') || '${zone}' end`

/** Numbers as JavaScript writes them: no `.0`, exponents only from 1e21 and below 1e-6. */
function double(c: string): string {
  const text = `${c}::DOUBLE::VARCHAR`
  const sign = `case when ${c} < 0 then '-' else '' end`
  const digits = `regexp_replace(split_part(${text}, 'e', 1), '[-.]', '', 'g')`
  const exponent = `try_cast(split_part(${text}, 'e', 2) as INTEGER)`
  return `case
    when isnan(${c}) then 'NaN'
    when isinf(${c}) then ${sign} || 'Infinity'
    when ${c} = 0 then '0'
    when not contains(${text}, 'e') then regexp_replace(${text}, '\\.0$', '')
    when abs(${c}::DOUBLE) >= 1e21 then ${text}
    when abs(${c}::DOUBLE) >= 1 then ${sign} || rpad(${digits}, ${exponent} + 1, '0')
    when abs(${c}::DOUBLE) >= 1e-6 then ${sign} || '0.' || repeat('0', -${exponent} - 1) || ${digits}
    else replace(${text}, 'e-0', 'e-') end`
}

/** SQL of the value's text in the unified value model; undefined for types without. */
function textSql(type: string, c: string): string | undefined {
  if (PLAIN.test(type)) return `${c}::VARCHAR`
  if (type === 'FLOAT' || type === 'DOUBLE') return double(c)
  if (type === 'BLOB') return `'0x' || lower(hex(${c}))`
  if (/^TIMESTAMP(?:_S|_MS|_NS)?$/.test(type)) return isoTimestamp(`${c}::VARCHAR`)
  if (type === 'TIMESTAMP WITH TIME ZONE') {
    return `case when isinf(${c}) then ${c}::VARCHAR
      else ${isoTimestamp(`timezone('UTC', ${c})::VARCHAR`, '+00:00')} end`
  }
  return undefined
}

/** SQL of the value in the type core/transfer/export/parquet.ts gives its column. */
function parquetSql(type: string, c: string): string | undefined {
  if (
    /^(?:BOOLEAN|SMALLINT|INTEGER|BIGINT|DOUBLE|DECIMAL\(.*\)|DATE|TIME|TIMESTAMP(?: WITH TIME ZONE)?|UUID)$/.test(type)
  )
    return c
  if (type === 'TINYINT' || type === 'UTINYINT') return `${c}::SMALLINT`
  if (type === 'USMALLINT') return `${c}::INTEGER`
  if (type === 'UINTEGER') return `${c}::BIGINT`
  if (type === 'FLOAT') return `${c}::DOUBLE`
  if (type === 'TIMESTAMP_S' || type === 'TIMESTAMP_MS') return `${c}::TIMESTAMP`
  // Through text, which cuts the nanoseconds off; the direct cast rounds.
  if (type === 'TIMESTAMP_NS') return `${c}::VARCHAR::TIMESTAMP`
  return textSql(type, c)
}

/** The statement that writes the result of `sql` (one statement with these `columns`) to the target. */
export function copySql(sql: string, columns: ResultColumn[], target: FileTarget): string | undefined {
  const toSql = target.format === 'csv' ? textSql : parquetSql
  const values: string[] = []
  for (const [i, { type }] of columns.entries()) {
    const value = toSql(type, `c${i}`)
    if (value === undefined) return undefined
    values.push(value)
  }
  // The closing parenthesis on a line of its own: the statement may end with a line comment.
  const source = `(${sql}\n) t(${columns.map((_, i) => `c${i}`).join(', ')})`
  const to = `to ${stringLiteral(target.path)}`
  if (target.format === 'parquet') {
    const names = uniqueNames(columns.map((c) => c.name))
    const select = values.map((v, i) => `${v} as ${quoteIdent(names[i]!)}`)
    return `copy (select ${select.join(', ')} from ${source}) ${to} (format parquet, use_tmp_file false)`
  }

  const { csv, compression = 'none' } = target
  if (csv.encoding !== 'utf-8' && csv.encoding !== 'utf-8-bom') return undefined
  const quote = stringLiteral(csv.quote)
  const fields = values.map((value) => {
    let text = `(${value})`
    // As in `csvField`: text that starts like a formula and is not a number.
    if (csv.escapeFormulas) {
      text = `case when regexp_matches(${text}, '^[=+\\-@]')
        and not regexp_full_match(${text}, '[+-]?\\d+(\\.\\d+)?([eE][+-]?\\d+)?') then '''' || ${text} else ${text} end`
    }
    const escaped =
      csv.escape === 'double'
        ? `replace(${text}, ${quote}, ${stringLiteral(csv.quote + csv.quote)})`
        : `replace(replace(${text}, '\\', '\\\\'), ${quote}, ${stringLiteral(`\\${csv.quote}`)})`
    return `${quote} || ${escaped} || ${quote}`
  })
  // Each line is a single text column, written as it is: DuckDB's own CSV has neither CRLF nor a byte order mark.
  // `concat` leaves out NULL, so NULL becomes an empty field.
  const line = `concat(${fields.join(`, ${stringLiteral(csv.delimiter)}, `)}, chr(13))`
  const bom = csv.encoding === 'utf-8-bom' ? '\uFEFF' : ''
  const header = `${bom}${csvLine(
    columns.map((c) => c.name),
    csv,
  )}\r`
  return `copy (select ${line} as ${quoteIdent(header)} from ${source}) ${to}
    (format csv, header true, quote '', escape '', compression ${compression}, use_tmp_file false)`
}
