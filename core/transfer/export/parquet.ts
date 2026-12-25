// Parquet export through DuckDB's `COPY … (FORMAT parquet)`.
import { createReadStream } from 'node:fs'
import { type FileHandle, mkdtemp, open, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sqlDialects } from '../../../engines/index.ts'
import { cellText, uniqueNames } from '../../values/model.ts'
import { AppError, type ResultColumn } from '../../types/index.ts'
import type { Exporter, Write } from './common.ts'

// Parquet needs one type per column for the whole file, so rows are staged as JSON lines with one text per value in a
// temporary file (bounded memory). An in-memory DuckDB then checks which columns convert to their target type and
// writes the file.

const { quoteIdent, stringLiteral } = sqlDialects.duckdb

/** SQL of the typed value from the text column `c`, NULL where the text does not fit. */
type Target = (c: string) => string

/** `shape`: what the text must look like, where DuckDB's cast accepts more (e.g. rounds `1.5` to an integer). */
const target =
  (type: string, shape: string): Target =>
  (c) =>
    `case when regexp_full_match(${c}, '${shape}') then try_cast(${c} as ${type}) end`

const INTEGER = '\\s*[+-]?\\d+\\s*'
const DATE = '\\d{4}-\\d{2}-\\d{2}'
const TIME = '([01]\\d|2[0-3]):\\d{2}:\\d{2}(\\.\\d{1,9})?'
const TIMESTAMP = `${DATE}([T ]${TIME})?`

/** Best-effort mapping of driver type names to Parquet types; unknown types become strings. */
function parquetTarget(type: string): Target | undefined {
  const t = type.toLowerCase()
  const dec = t.match(/^(?:decimal|numeric)\((\d+),\s*(\d+)\)$/)
  // Digits beyond the scale are rounded half away from zero.
  if (dec) {
    return Number(dec[1]) <= 38 ? (c) => `try_cast(${c} as DECIMAL(${Number(dec[1])},${Number(dec[2])}))` : undefined
  }
  if (/^(bool|boolean|bit)$/.test(t)) return target('BOOLEAN', '(?i)true|t|1|false|f|0')
  if (/^(tinyint|smallint|int2|tiny|short|utinyint)$/.test(t)) return target('SMALLINT', INTEGER)
  if (/^(int|integer|int4|int24|mediumint|year|usmallint)$/.test(t)) return target('INTEGER', INTEGER)
  if (/^(bigint|int8|long|longlong|uinteger)$/.test(t)) return target('BIGINT', INTEGER)
  if (/^(real|float4)$/.test(t)) return (c) => `try_cast(${c} as FLOAT)`
  if (/^(double|double precision|float|float8)$/.test(t)) return (c) => `try_cast(${c} as DOUBLE)`
  if (/^(date|newdate)$/.test(t)) return target('DATE', DATE)
  if (/^(time|time without time zone)$/.test(t)) return target('TIME', TIME)
  if (/^(timestamp with time zone|timestamptz|datetimeoffset)$/.test(t)) {
    return target('TIMESTAMPTZ', `${TIMESTAMP}(Z|[+-]\\d{2}(:?\\d{2})?)?`)
  }
  if (/^(timestamp2?|timestamp without time zone|datetime2?|smalldatetime|timestamp_(s|ms|ns))$/.test(t)) {
    return target('TIMESTAMP', TIMESTAMP)
  }
  if (/^(uuid|uniqueidentifier)$/.test(t)) {
    return target('UUID', '(?i)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}')
  }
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

/** DuckDB's default for the longest JSON line; a higher limit makes it read the file with fewer threads. */
const OBJECT_SIZE = 16_777_216

export function parquetExporter(write: Write): Exporter {
  let columns: ResultColumn[] | undefined
  let objectSize = OBJECT_SIZE
  let staging: Promise<{ dir: string; file: FileHandle }> | undefined
  const stage = () =>
    (staging ??= mkdtemp(join(tmpdir(), STAGING_PREFIX)).then(async (dir) => ({
      dir,
      file: await open(join(dir, 'rows.jsonl'), 'w'),
    })))
  return {
    columns: (c) => {
      columns = c
    },
    rows: async (rows) => {
      const { file } = await stage()
      // Values as texts in objects { c0, c1, … }, read by DuckDB as VARCHAR columns.
      const lines = rows.map((row) => {
        const fields = row.map((v, i) => `"c${i}":${v === null ? 'null' : JSON.stringify(cellText(v))}`)
        const line = `{${fields.join(',')}}\n`
        // At most 3 bytes per UTF-16 code unit.
        objectSize = Math.max(objectSize, line.length * 3)
        return line
      })
      await file.write(lines.join(''))
    },
    finish: async () => {
      if (!columns) throw new AppError('noResultSet', 'The statement returned no result set.')
      const { dir, file } = await stage()
      await file.close()
      const names = uniqueNames(columns.map((c) => c.name))
      const targets = columns.map((c) => parquetTarget(c.type))
      const out = join(dir, 'out.parquet')
      const source = `read_json(${stringLiteral(join(dir, 'rows.jsonl'))}, format = 'newline_delimited',
        columns = {${names.map((_, i) => `c${i}: 'VARCHAR'`).join(', ')}}, maximum_object_size = ${objectSize})`
      const { loadDriver } = await import('../../engine/registry.ts')
      const session = await (
        await loadDriver('duckdb')
      ).connect({ id: 'parquet-export', name: 'parquet-export', dialect: 'duckdb', file: ':memory:' })
      try {
        // Timestamps without a zone count as UTC in a TIMESTAMPTZ column.
        await session.execute(`set timezone = 'UTC'`, { rowLimit: 1 })
        // A target type is only used when every value of the column converts; otherwise the column becomes a string.
        const checks = targets.map((t, i) => (t ? `count(c${i}) = count(${t(`c${i}`)})` : 'false'))
        const { resultSets } = await session.execute(`select ${checks.join(', ')} from ${source}`, { rowLimit: 1 })
        const fits = resultSets[0]!.rows[0]!
        const select = names.map((name, i) => `${fits[i] ? targets[i]!(`c${i}`) : `c${i}`} as ${quoteIdent(name)}`)
        await session.execute(
          `copy (select ${select.join(', ')} from ${source}) to ${stringLiteral(out)}
           (format parquet, row_group_size ${ROW_GROUP})`,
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
