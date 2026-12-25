// Exports written to a file (core/transfer/export/file.ts): temporary file, cancelling, masking; option parsing of
// server/utils/exports.ts
import { afterAll, beforeAll, test } from 'bun:test'
import { readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import type { ExportOptions } from '../core/transfer/export/index.ts'
import { abortExports, cancelExports, exportProgress, writeExport } from '../core/transfer/export/file.ts'
import type { MaskOptions } from '../core/mcp/masking.ts'
import { fileFormat, scanSql } from '../core/transfer/file-formats.ts'
import { connect } from '../engines/duckdb/native.ts'
import { AppError, type RowSink } from '../core/types/index.ts'
import { defaultCsvOptions } from '../core/values/model.ts'
import { assertEquals, assertRejects } from './assert.ts'
import { httpErrorOf, serverGlobals, tempDir } from './helpers.ts'

serverGlobals()

// Through a variable, so that type checking (tsconfig.bun.json) does not follow it into the Nitro sources.
const path = '../server/utils/exports.ts'
const { parseCompression, parseFormat, parseInsertOptions } = (await import(path)) as {
  parseFormat(value: unknown): string
  parseCompression(value: unknown, format: string): string | undefined
  parseInsertOptions(body: unknown, dialect: ExportOptions['dialect']): ExportOptions
}

let dir: string
// The data directory holds the markers of the temporary files (core/data/part-files.ts).
const dataDir = process.env.COLWERK_DATA_DIR
beforeAll(async () => (dir = process.env.COLWERK_DATA_DIR = await tempDir()))
afterAll(async () => {
  if (dataDir === undefined) delete process.env.COLWERK_DATA_DIR
  else process.env.COLWERK_DATA_DIR = dataDir
  await rm(dir, { recursive: true, force: true })
})
const markers = () => readdir(join(dir, 'part-files'))

const columns = [
  { name: 'id', type: 'int' },
  { name: 'secret', type: 'text' },
]
const produce = async (sink: RowSink) => {
  sink.columns(columns)
  await sink.rows([
    [1, 'a'],
    [2, 'b'],
  ])
}
const text = async (file: string) => (await readFile(file, 'utf8')).replace(/^\uFEFF/, '')
// Files in the directory whose names start with `name`: the target and any temporary file next to it.
const filesOf = async (name: string) => (await readdir(dir)).filter((f) => f.startsWith(name))

test('the export is written to the file, without a temporary file left', async () => {
  const file = join(dir, 'ok.json')
  assertEquals(await writeExport('t1', 'json', file, produce), [])
  assertEquals(JSON.parse(await text(file)), [
    { id: 1, secret: 'a' },
    { id: 2, secret: 'b' },
  ])
  assertEquals(await filesOf('ok.json'), ['ok.json'])
  assertEquals(await markers(), [])
})

test('a failed export leaves an existing file untouched and removes its temporary file', async () => {
  const file = join(dir, 'kept.csv')
  await writeFile(file, 'old')
  await assertRejects(
    () =>
      writeExport('t2', 'csv', file, async (sink) => {
        sink.columns(columns)
        throw new Error('query failed')
      }),
    Error,
    'query failed',
  )
  assertEquals(await readFile(file, 'utf8'), 'old')
  assertEquals(await filesOf('kept.csv'), ['kept.csv'])
  assertEquals(await markers(), [])
})

test('a statement without a result set is an error', async () => {
  const file = join(dir, 'empty.csv')
  const error = await assertRejects(() => writeExport('t3', 'csv', file, async () => {}), AppError)
  assertEquals((error as AppError).key, 'noResultSet')
  assertEquals(await filesOf('empty.csv'), [])
})

test('cancelExports aborts the running exports of its tab only', async () => {
  const gate = Promise.withResolvers<void>()
  let started = 0
  const both = Promise.withResolvers<void>()
  const slow = async (sink: RowSink) => {
    sink.columns(columns)
    if (++started === 2) both.resolve()
    await gate.promise
    await sink.rows([[1, 'a']])
  }
  const cancelled = writeExport('t4', 'csv', join(dir, 'cancelled.csv'), slow)
  const other = writeExport('t5', 'csv', join(dir, 'other.csv'), slow)
  await both.promise
  cancelExports('t4')
  gate.resolve()
  const error = await assertRejects(() => cancelled, AppError)
  assertEquals((error as AppError).key, 'exportCancelled')
  assertEquals((error as AppError).code, 'ECANCEL')
  await other
  assertEquals([await filesOf('cancelled.csv'), await filesOf('other.csv')], [[], ['other.csv']])
})

// At shutdown (server/plugins/shutdown.ts).
test('abortExports aborts every export and resolves once their temporary files are removed', async () => {
  const started = Promise.withResolvers<void>()
  const endless = async (sink: RowSink) => {
    sink.columns(columns)
    started.resolve()
    for (;;) {
      await sink.rows([[1, 'a']])
      await new Promise((r) => setTimeout(r, 10))
    }
  }
  const running = writeExport('t7', 'csv', join(dir, 'aborted.csv'), endless)
  const failed = assertRejects(() => running, AppError)
  await started.promise
  await abortExports()
  assertEquals(await filesOf('aborted.csv'), [])
  await failed
})

test('masked columns are returned and written masked', async () => {
  const file = join(dir, 'masked.json')
  const mask: MaskOptions = { rules: [], columns: ['secret'], hash: (s) => s }
  assertEquals(await writeExport('t6', 'json', file, produce, { mask }), ['secret'])
  const rows = JSON.parse(await text(file)) as { id: number; secret: string }[]
  assertEquals(
    rows.map((r) => r.id),
    [1, 2],
  )
  assertEquals(
    rows.some((r) => r.secret === 'a' || r.secret === 'b'),
    false,
  )
})

// Enough rows that the compression fills its buffers and hands over several chunks.
const manyRows = Array.from({ length: 50_000 }, (_, i) => [i, crypto.randomUUID()])
for (const [compression, extension, magic] of [
  ['gzip', 'gz', [0x1f, 0x8b]],
  ['zstd', 'zst', [0x28, 0xb5]],
] as const) {
  for (const format of ['csv', 'json', 'ndjson'] as const) {
    test(`${format} compressed with ${compression} reads back through the import's reader`, async () => {
      const file = join(dir, `many.${format}.${extension}`)
      const all = async (sink: RowSink) => {
        sink.columns(columns)
        for (let i = 0; i < manyRows.length; i += 1000) await sink.rows(manyRows.slice(i, i + 1000))
      }
      await writeExport('t8', format, file, all, { compression })
      assertEquals([...(await readFile(file)).subarray(0, 2)], [...magic])
      const conn = await connect(`:memory:${format}-${compression}`, false, false)
      try {
        const result = await conn.query(
          `select count(*)::int, max(id)::int, max(secret)::varchar from ${scanSql(file, fileFormat(file)!)}`,
        )
        const max = manyRows.map((r) => r[1] as string).reduce((a, b) => (a > b ? a : b))
        assertEquals(await result.next(), [[manyRows.length, manyRows.length - 1, max]])
        result.close()
      } finally {
        conn.close()
      }
    })
  }
}

test('a cancelled compressed export leaves no file', async () => {
  const file = join(dir, 'cancelled.csv.gz')
  const run = writeExport(
    't9',
    'csv',
    file,
    async (sink) => {
      await produce(sink)
      cancelExports('t9')
      await produce(sink)
    },
    { compression: 'gzip' },
  )
  assertEquals(((await assertRejects(() => run, AppError)) as AppError).key, 'exportCancelled')
  assertEquals(await filesOf('cancelled.csv.gz'), [])
})

test('the progress counts the rows and bytes written, until the export is done', async () => {
  const file = join(dir, 'progress.csv')
  assertEquals(exportProgress('t10'), undefined)
  const seen: unknown[] = []
  const observed = () => {
    const { elapsedMs, ...progress } = exportProgress('t10')!
    assertEquals(elapsedMs >= 0, true)
    seen.push(progress)
  }
  await writeExport(
    't10',
    'csv',
    file,
    async (sink) => {
      observed()
      await produce(sink)
      observed()
    },
    { total: 4, csv: { ...defaultCsvOptions, encoding: 'utf-8' } },
  )
  const bytes = (await readFile(file)).length
  assertEquals(seen, [
    { done: 0, total: 4, unit: 'rows', bytes: 0 },
    { done: 2, total: 4, unit: 'rows', bytes },
  ])
  assertEquals(exportProgress('t10'), undefined)
})

test('parseCompression accepts gzip and zstd for the text formats only', async () => {
  assertEquals(parseCompression(undefined, 'parquet'), undefined)
  assertEquals(parseCompression('gzip', 'csv'), 'gzip')
  assertEquals(parseCompression('zstd', 'insert'), 'zstd')
  assertEquals((await httpErrorOf(() => parseCompression('zip', 'csv'))).statusCode, 400)
  assertEquals((await httpErrorOf(() => parseCompression('toString', 'csv'))).statusCode, 400)
  assertEquals((await httpErrorOf(() => parseCompression('gzip', 'xlsx'))).statusCode, 400)
})

test('parseFormat accepts the export formats only', async () => {
  assertEquals(parseFormat('csv'), 'csv')
  const error = await httpErrorOf(() => parseFormat('exe'))
  assertEquals(error.statusCode, 400)
  assertEquals(error.message.startsWith('format must be one of csv'), true)
})

test('parseInsertOptions needs a table of 1-3 parts and keeps the batch size in range', async () => {
  assertEquals(parseInsertOptions({ table: ['t'] }, 'postgres'), { dialect: 'postgres', table: ['t'], batchSize: 100 })
  assertEquals(parseInsertOptions({ table: ['db', 's', 't'], batchSize: 0 }, 'mysql').batchSize, 1)
  assertEquals(parseInsertOptions({ table: ['t'], batchSize: 50_000 }, 'mysql').batchSize, 10_000)
  assertEquals(parseInsertOptions({ table: ['t'], batchSize: 2.5 }, 'mysql').batchSize, 100)
  assertEquals(parseInsertOptions({ table: ['t'], batchSize: '500' }, 'mysql').batchSize, 100)
  for (const body of [
    undefined,
    {},
    { table: 't' },
    { table: [] },
    { table: ['a', 'b', 'c', 'd'] },
    { table: ['s', ''] },
  ]) {
    const error = await httpErrorOf(() => parseInsertOptions(body, 'postgres'))
    assertEquals([error.statusCode, error.data], [400, { key: 'insertTableRequired' }])
  }
})
