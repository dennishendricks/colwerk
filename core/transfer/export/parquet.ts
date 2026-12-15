// Parquet export through DuckDB's `COPY … (FORMAT parquet)`.
import { createReadStream } from 'node:fs'
import { type FileHandle, mkdtemp, open, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { sqlDialects } from '../../../engines/index.ts'
import { cellText, uniqueNames } from '../../values/model.ts'
import { AppError, type CellValue, type ResultColumn } from '../../types/index.ts'
import type { Exporter, Write } from './common.ts'
import { parseTimestamp } from './timestamp.ts'

// Parquet needs one type per column for the whole file, so rows are staged as JSON lines in a temporary file
// (bounded memory) while each column is checked against its target type. `finish` converts them into a second file
// of JSON lines with one text per value, which an in-memory DuckDB reads, casts and writes as Parquet.

const { quoteIdent, stringLiteral } = sqlDialects.duckdb

/** A DuckDB column type and the conversion of a value into text for it; `undefined` = the value does not fit. */
interface Target {
  /** SQL of the typed value from the text column `c`. */
  sql: (c: string) => string
  convert: (v: CellValue) => string | undefined
}

const cast = (type: string) => (c: string) => `${c}::${type}`

const STRING: Target = { sql: (c) => c, convert: cellText }

const BOOLEANS = new Map([
  ['true', true],
  ['t', true],
  ['1', true],
  ['false', false],
  ['f', false],
  ['0', false],
])

function integer(bits: 16 | 32 | 64): Target {
  const limit = 2n ** BigInt(bits - 1)
  return {
    sql: cast(bits === 64 ? 'BIGINT' : bits === 32 ? 'INTEGER' : 'SMALLINT'),
    convert: (v) => {
      const text = typeof v === 'number' || typeof v === 'string' ? String(v).trim() : ''
      if (!/^[+-]?\d+$/.test(text)) return undefined
      const n = BigInt(text)
      return n < -limit || n >= limit ? undefined : String(n)
    },
  }
}

function float(type: 'FLOAT' | 'DOUBLE'): Target {
  return {
    sql: cast(type),
    convert: (v) => {
      if (typeof v === 'number') return String(v)
      if (typeof v !== 'string' || v.trim() === '') return undefined
      return v === 'NaN' ? 'NaN' : Number.isNaN(Number(v)) ? undefined : String(Number(v))
    },
  }
}

/** Digits beyond the scale are rounded half away from zero. */
function decimal(precision: number, scale: number): Target {
  const limit = 10n ** BigInt(precision)
  return {
    sql: cast(`DECIMAL(${precision},${scale})`),
    convert: (v) => {
      const m = (typeof v === 'number' ? v.toFixed(scale) : typeof v === 'string' ? v.trim() : '').match(
        /^([+-]?)(\d*)(?:\.(\d*))?$/,
      )
      if (!m || !(m[2] || m[3])) return undefined
      const [, sign, int, frac = ''] = m
      let n = BigInt(int + frac.slice(0, scale).padEnd(scale, '0'))
      if (frac.length > scale && frac[scale]! >= '5') n++
      if (n >= limit) return undefined
      const digits = String(n).padStart(scale + 1, '0')
      return `${sign === '-' ? '-' : ''}${digits.slice(0, digits.length - scale)}${scale ? `.${digits.slice(-scale)}` : ''}`
    },
  }
}

const MICROS_PER_DAY = 86_400_000_000n

const DATE: Target = {
  sql: (c) => `(date '1970-01-01' + ${c}::INTEGER)`,
  convert: (v) => {
    const t = parseTimestamp(v)
    return t && !t.time && !t.zone ? String(t.micros / MICROS_PER_DAY) : undefined
  },
}

const TIME: Target = {
  sql: (c) => `(time '00:00:00' + to_microseconds(${c}::BIGINT))`,
  convert: (v) => {
    const m = typeof v === 'string' ? v.match(/^(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?$/) : null
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59 || Number(m[3]) > 59) return undefined
    return String(
      BigInt((Number(m[1]) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1_000_000n +
        BigInt((m[4] ?? '').padEnd(6, '0').slice(0, 6)),
    )
  },
}

function timestamp(utc: boolean): Target {
  return {
    sql: (c) => (utc ? `make_timestamp(${c}::BIGINT)::TIMESTAMPTZ` : `make_timestamp(${c}::BIGINT)`),
    convert: (v) => {
      const t = parseTimestamp(v)
      return t && (utc || !t.zone) ? String(t.micros) : undefined
    },
  }
}

const UUID: Target = {
  sql: cast('UUID'),
  convert: (v) =>
    typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v : undefined,
}

/** Best-effort mapping of driver type names to Parquet types; unknown types become strings. */
function parquetTarget(type: string): Target | undefined {
  const t = type.toLowerCase()
  const dec = t.match(/^(?:decimal|numeric)\((\d+),\s*(\d+)\)$/)
  if (dec) return Number(dec[1]) <= 38 ? decimal(Number(dec[1]), Number(dec[2])) : undefined
  if (/^(bool|boolean|bit)$/.test(t)) {
    return {
      sql: cast('BOOLEAN'),
      convert: (v) => {
        const b = typeof v === 'boolean' ? v : BOOLEANS.get(String(v).toLowerCase())
        return b === undefined ? undefined : String(b)
      },
    }
  }
  if (/^(tinyint|smallint|int2|tiny|short|utinyint)$/.test(t)) return integer(16)
  if (/^(int|integer|int4|int24|mediumint|year|usmallint)$/.test(t)) return integer(32)
  if (/^(bigint|int8|long|longlong|uinteger)$/.test(t)) return integer(64)
  if (/^(real|float4)$/.test(t)) return float('FLOAT')
  if (/^(double|double precision|float|float8)$/.test(t)) return float('DOUBLE')
  if (/^(date|newdate)$/.test(t)) return DATE
  if (/^(time|time without time zone)$/.test(t)) return TIME
  if (/^(timestamp with time zone|timestamptz|datetimeoffset)$/.test(t)) return timestamp(true)
  if (/^(timestamp2?|timestamp without time zone|datetime2?|smalldatetime|timestamp_(s|ms|ns))$/.test(t)) {
    return timestamp(false)
  }
  if (/^(uuid|uniqueidentifier)$/.test(t)) return UUID
  return undefined
}

const ROW_GROUP = 100_000

const STAGING_PREFIX = 'colwerk-export-'

/**
 * Removes staging folders that a crashed or killed process left behind. Only those older than a day: another Colwerk
 * process may be exporting into a newer one.
 */
export async function removeStaleExportDirs(): Promise<void> {
  const dir = tmpdir()
  for (const name of await readdir(dir)) {
    if (!name.startsWith(STAGING_PREFIX)) continue
    const path = join(dir, name)
    const { mtimeMs } = await stat(path).catch(() => ({ mtimeMs: Date.now() }))
    if (Date.now() - mtimeMs > 86_400_000) await rm(path, { recursive: true, force: true }).catch(() => {})
  }
}

export function parquetExporter(write: Write): Exporter {
  let columns: ResultColumn[] | undefined
  let targets: (Target | undefined)[] = []
  let staging: Promise<{ dir: string; file: FileHandle }> | undefined
  const stage = () =>
    (staging ??= mkdtemp(join(tmpdir(), STAGING_PREFIX)).then(async (dir) => ({
      dir,
      file: await open(join(dir, 'rows.jsonl'), 'w'),
    })))
  return {
    columns: (c) => {
      columns = c
      targets = c.map((column) => parquetTarget(column.type))
    },
    rows: async (rows) => {
      const { file } = await stage()
      // A target type is only used when every value of the column converts; otherwise the column becomes a string.
      for (const row of rows) {
        row.forEach((v, i) => {
          if (v !== null && targets[i]?.convert(v) === undefined) targets[i] = undefined
        })
      }
      await file.write(rows.map((row) => `${JSON.stringify(row)}\n`).join(''))
    },
    finish: async () => {
      if (!columns) throw new AppError('noResultSet', 'The statement returned no result set.')
      const { dir, file } = await stage()
      await file.close()
      const names = uniqueNames(columns.map((c) => c.name))
      const types = targets.map((t) => t ?? STRING)

      // Values as texts in objects { c0, c1, … }, read by DuckDB as VARCHAR columns.
      const texts = await open(join(dir, 'texts.jsonl'), 'w')
      try {
        let lines: string[] = []
        for await (const line of createInterface({
          input: createReadStream(join(dir, 'rows.jsonl')),
          crlfDelay: Infinity,
        })) {
          const row = JSON.parse(line) as CellValue[]
          lines.push(
            JSON.stringify(Object.fromEntries(row.map((v, i) => [`c${i}`, v === null ? null : types[i]!.convert(v)]))),
          )
          if (lines.length === 10_000) {
            await texts.write(`${lines.join('\n')}\n`)
            lines = []
          }
        }
        if (lines.length) await texts.write(`${lines.join('\n')}\n`)
      } finally {
        await texts.close()
      }

      const out = join(dir, 'out.parquet')
      const source = `read_json(${stringLiteral(join(dir, 'texts.jsonl'))}, format = 'newline_delimited',
        columns = {${names.map((_, i) => `c${i}: 'VARCHAR'`).join(', ')}}, maximum_object_size = 1073741824)`
      const select = names.map((name, i) => `${types[i]!.sql(`c${i}`)} as ${quoteIdent(name)}`).join(', ')
      const { loadDriver } = await import('../../engine/registry.ts')
      const session = await (
        await loadDriver('duckdb')
      ).connect({ id: 'parquet-export', name: 'parquet-export', dialect: 'duckdb', file: ':memory:' })
      try {
        // TIMESTAMPTZ casts from TIMESTAMP in the session's time zone; the values are UTC.
        await session.execute(`set timezone = 'UTC'`, { rowLimit: 1 })
        await session.execute(
          `copy (select ${select} from ${source}) to ${stringLiteral(out)} (format parquet, row_group_size ${ROW_GROUP})`,
          { rowLimit: 1 },
        )
      } finally {
        await session.close()
      }
      for await (const chunk of createReadStream(out)) await write(chunk as Uint8Array)
    },
    dispose: async () => {
      await staging?.then(
        async ({ dir, file }) => {
          await file.close().catch(() => {})
          await rm(dir, { recursive: true, force: true })
        },
        () => {},
      )
    },
  }
}
