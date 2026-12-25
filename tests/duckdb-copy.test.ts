// Files DuckDB writes itself (engines/duckdb/copy.ts): the same as the export of the streamed rows
import { afterAll, beforeAll, describe, test } from 'bun:test'
import { readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { gunzipSync, zstdDecompressSync } from 'node:zlib'
import type { ExportFormat } from '../core/transfer/export/index.ts'
import { cancelExports, exportProgress, writeExport, type WriteExportOptions } from '../core/transfer/export/file.ts'
import type { QueryParams } from '../core/sql/params.ts'
import type { Session } from '../core/types/index.ts'
import { type CsvOptions, defaultCsvOptions } from '../core/values/model.ts'
import { duckdbDriver } from '../engines/duckdb/driver.ts'
import { assert, assertEquals, assertRejects } from './assert.ts'
import { tempDir } from './helpers.ts'

let dir: string
let s: Session
const dataDir = process.env.COLWERK_DATA_DIR
beforeAll(async () => {
  dir = process.env.COLWERK_DATA_DIR = await tempDir()
  s = await duckdbDriver.connect({ id: 'copy-test', name: 'duck', dialect: 'duckdb', file: ':memory:' })
  // Not UTC, so a missing conversion shows.
  await s.execute(`set timezone = 'America/New_York'`, { rowLimit: 1 })
})
afterAll(async () => {
  await s.close()
  if (dataDir === undefined) delete process.env.COLWERK_DATA_DIR
  else process.env.COLWERK_DATA_DIR = dataDir
  await rm(dir, { recursive: true, force: true })
})

let n = 0
/** Exports `sql`; `direct`: whether DuckDB wrote the file itself, undefined if it was not asked. */
async function run(
  sql: string,
  format: ExportFormat,
  { params, ...options }: WriteExportOptions & { params?: QueryParams } = {},
  copy = true,
) {
  const file = join(dir, `${n++}.${format}`)
  let direct: boolean | undefined
  await writeExport('t', format, file, (sink) => s.stream(sql, sink, params), {
    ...options,
    direct: copy ? async (target) => (direct = await s.exportFile!(sql, target, params)) : undefined,
  })
  return { file, direct }
}

/** Both ways of exporting `sql` as CSV give the same bytes. */
async function sameCsv(sql: string, options: WriteExportOptions & { params?: QueryParams } = {}, direct = true) {
  const copied = await run(sql, 'csv', options)
  const streamed = await run(sql, 'csv', options, false)
  assertEquals(copied.direct, direct)
  assertEquals(await readFile(copied.file, 'utf8'), await readFile(streamed.file, 'utf8'))
}

const describeFile = async (file: string) => {
  const rows = async (sql: string) => (await s.execute(sql, { rowLimit: 1000 })).resultSets[0]!.rows
  return {
    types: await rows(`select column_name, column_type from (describe select * from read_parquet('${file}'))`),
    rows: await rows(`select * from read_parquet('${file}')`),
  }
}
async function sameParquet(sql: string, direct = true) {
  const copied = await run(sql, 'parquet')
  const streamed = await run(sql, 'parquet', {}, false)
  assertEquals(copied.direct, direct)
  assertEquals(await describeFile(copied.file), await describeFile(streamed.file))
}

const VALUES = `
  select true as b, -1::tinyint as i1, 200::utinyint as u1, 1::smallint as i2, 60000::usmallint as u2, 7 as i4,
    4000000000::uinteger as u4, 9007199254740993 as i8, 18446744073709551615::ubigint as u8,
    -170141183460469231731687303715884105727::hugeint as i16, 12.50::decimal(12,2) as d, -0.05::decimal(4,2) as e,
    5::decimal(5,0) as z, 'a;"b"' || chr(10) || '\\c''' as t, '{"k": [1]}'::json as j, 'x'::enum('x', 'y') as en,
    '0E984725-C51C-4BF4-9960-E1C80E27ABA0'::uuid as id, '101'::bit as bits, '\\xAB\\x00'::blob as bin,
    date '2024-02-29' as day, time '13:14:15.5' as tm, timestamp '2024-01-02 03:04:05.123456' as ts,
    '2024-01-02 03:04:05'::timestamp_s as ts_s, '2024-01-02 03:04:05.12'::timestamp_ms as ts_ms,
    '2024-01-02 03:04:05.123456789'::timestamp_ns as ts_ns, timestamptz '2024-01-02 03:04:05.5+01' as tz,
    0.1::float as f, 2.0::double as f8, null::int as nothing, '' as empty, 1 as t, 'Größe 😀' as "q""n;"
  union all select ${Array(32).fill('null').join(', ')}`

test('csv: every type is written like the streamed values', () => sameCsv(VALUES))
test('parquet: types and values are those of the streamed export', () => sameParquet(VALUES))

test('csv: dates out of the ordinary, infinities', () =>
  sameCsv(`select d, d::timestamp as ts, d::timestamptz as tz from (values
    ('infinity'::date), ('-infinity'), ('0044-03-15 (BC)'), ('0001-01-01'), ('12024-01-01'), (null)) t(d)`))

test('csv: doubles are written like in JavaScript', async () => {
  const numbers = `(values (0), ('-0.0'), (1), (-1), (100), (0.1), (1e15), (123456789012345678), (-1e16), (1.5e20), (1e21),
    (-1.25e21), (1e300), (1e-4), (1.5e-5), (-1e-6), (9.99e-7), (1.5e-7), (-1e-10), (5e-324), (1.7976931348623157e308),
    ('nan'), ('inf'), ('-inf')) t(x)`
  await sameCsv(`select x::double as x from ${numbers}`)
  await sameCsv(`select try_cast(x::double as float) as x from ${numbers}`)
  // Seeded, over all magnitudes.
  await s.execute('select setseed(0.5)', { rowLimit: 1 })
  await s.execute(
    `create table doubles as select (random() - 0.5) * pow(10, floor(random() * 60 - 30)) as x from range(50000)`,
    { rowLimit: 1 },
  )
  await sameCsv('select x, x::float as f from doubles')
})

describe('csv options', () => {
  const sql = `select * from (values ('=1+1', -5), ('+x', 2), ('-12.50', 3), ('@a', 4), ('it''s "q" \\ x', 5),
    ('=a' || chr(10) || 'b', 6), ('-1' || chr(10), 7)) t("a'b\\", n)`
  const options: Partial<CsvOptions>[] = [
    { delimiter: ',', quote: "'", encoding: 'utf-8' },
    { delimiter: '\t', escape: 'backslash' },
    { delimiter: '|', quote: "'", escape: 'backslash', escapeFormulas: true },
    { escapeFormulas: true },
  ]
  for (const o of options) test(JSON.stringify(o), () => sameCsv(sql, { csv: { ...defaultCsvOptions, ...o } }))
  for (const encoding of ['utf-16le', 'windows-1252'] as const) {
    test(`${encoding} is streamed`, () => sameCsv(sql, { csv: { ...defaultCsvOptions, encoding } }, false))
  }

  test('compressed', async () => {
    const plain = await readFile((await run(sql, 'csv')).file)
    for (const [compression, unpack] of [
      ['gzip', gunzipSync],
      ['zstd', zstdDecompressSync],
    ] as const) {
      const { file, direct } = await run(sql, 'csv', { compression })
      assertEquals(direct, true)
      assertEquals(unpack(await readFile(file)).toString(), plain.toString())
    }
  })
})

test('statements: order, comments, parameters, empty results', async () => {
  await sameCsv('select (i * 7919) % 300007 as i from range(300007) t(i) order by 1 -- all of them')
  await sameCsv('/* a */ with x as (select 1 as a) from x;')
  await sameCsv('describe select 1 as a')
  await sameCsv('select 1 as a where false')
  await sameParquet('select 1 as a, 2.5::decimal(3,1) as b where false')
  const params: QueryParams = { min: { type: 'number', value: '2' }, name: { type: 'text', value: "it's" } }
  await sameCsv('select i, ${name}::text as p from range(5) t(i) where i > ${min}', { params })
  // A variable as a column has no type before it is bound.
  await sameCsv('select ${name} as p', { params }, false)
})

test('nested types and statements that cannot be copied are streamed', async () => {
  await sameCsv(`select [1, 2] as l, {'a': 1} as s, interval 1 day as i`, {}, false)
  await sameParquet(`select [1, 2] as l`, false)
  await sameCsv('explain select 1', {}, false)
})

test('errors are those of the statement, and leave no file', async () => {
  const before = (await readdir(dir)).sort()
  const missing = await assertRejects(() => run('select * from missing_table', 'csv'))
  assert(missing.message.includes('missing_table') && !missing.message.includes('copy ('))
  const failed = await assertRejects(() => run(`select ('x' || i)::int as a from range(3) t(i)`, 'parquet'))
  assert(failed.message.includes('x0') && !failed.message.includes('copy ('))
  assertEquals((await readdir(dir)).sort(), before)
  // The session goes on.
  await sameCsv('select 1 as a')
})

test('masked exports are never written by the database', async () => {
  const mask = { rules: [], columns: ['a'], hash: (v: string) => v }
  const { file, direct } = await run(`select 'secret' as a`, 'csv', { mask })
  assertEquals(direct, undefined)
  assert(!(await readFile(file, 'utf8')).includes('secret'))
})

test('cancelling interrupts the COPY; its progress is the size of the file', async () => {
  const before = (await readdir(dir)).sort()
  const running = run('select i, md5(i::varchar) as h from range(1000000000) t(i)', 'csv')
  const failed = assertRejects(() => running)
  while (!exportProgress('t')?.bytes) await Bun.sleep(5)
  const progress = exportProgress('t')!
  assertEquals([progress.unit, progress.total, progress.done], ['bytes', undefined, progress.bytes])
  cancelExports('t')
  await s.cancel()
  await failed
  assertEquals(exportProgress('t'), undefined)
  assertEquals((await readdir(dir)).sort(), before)
})
