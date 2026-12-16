// Column statistics: the sample where the catalog has none, and the catalog readers of the engines
import { test } from 'bun:test'
import { introspect } from '../core/engine/catalog.ts'
import { assertEquals } from './assert.ts'
import { SAMPLE_ROWS, tableStats } from '../core/analysis/column-stats.ts'
import { duckdbDriver } from '../engines/duckdb/driver.ts'
import { histogramStats } from '../engines/mssql/stats.ts'
import { mysqlHistogramStats } from '../engines/mysql/stats.ts'
import { parsePgArray } from '../engines/postgres/stats.ts'

test('column stats: a DuckDB table without catalog statistics is profiled from a limited sample', async () => {
  const s = await duckdbDriver.connect({ id: 'stats-test', name: 'stats', dialect: 'duckdb', file: ':memory:' })
  try {
    await s.execute(
      `create table t as select i as id, case when i % 4 = 0 then null else 'v' || (i % 3) end as code
       from range(1, 30001) r(i)`,
      { rowLimit: 1 },
    )
    const columns = await introspect(s, { kind: 'columns', schema: 'main', table: 't' })
    // Without a row estimate: the first rows, never more than SAMPLE_ROWS.
    const first = await tableStats(s, 'duckdb', 'main', 't', columns, null)
    assertEquals(first.sample, { rows: SAMPLE_ROWS, method: 'first' })
    assertEquals(first.gatherStats, null)
    const code = first.columns.find((c) => c.name === 'code')!
    assertEquals(code.source, 'sample')
    assertEquals(code.nullFraction, 0.25)
    assertEquals(code.distinct, 3)
    assertEquals([code.min, code.max], ['v0', 'v2'])
    assertEquals(code.top.length, 3)
    // A large table: random pages through TABLESAMPLE, still at most SAMPLE_ROWS.
    await s.execute('insert into t select i, null from range(30001, 600001) r(i)', { rowLimit: 1 })
    const pages = await tableStats(s, 'duckdb', 'main', 't', columns, 600_000)
    assertEquals(pages.sample?.method, 'pages')
    assertEquals(pages.sample!.rows > 0 && pages.sample!.rows <= SAMPLE_ROWS, true)
  } finally {
    await s.close()
  }
})

test('column stats: PostgreSQL array literals of pg_stats', () => {
  assertEquals(parsePgArray('{}'), [])
  assertEquals(parsePgArray(null), [])
  assertEquals(parsePgArray('{1,2,NULL}'), ['1', '2', null])
  assertEquals(parsePgArray('{"a b","x,y","q\\"r","NULL"}'), ['a b', 'x,y', 'q"r', 'NULL'])
  assertEquals(parsePgArray('{"{1,2}","{3}"}'), ['{1,2}', '{3}'])
})

test('column stats: SQL Server histogram steps', () => {
  const stats = histogramStats(
    [
      { key: null, equal: 10, distinctRange: 0 },
      { key: '1', equal: 5, distinctRange: 0 },
      { key: '9', equal: 50, distinctRange: 7 },
    ],
    100,
  )
  assertEquals(stats, {
    nullFraction: 0.1,
    distinct: 9,
    min: '1',
    max: '9',
    top: [
      { value: '9', fraction: 0.5 },
      { value: '1', fraction: 0.05 },
    ],
  })
})

test('column stats: MySQL histograms, singleton and equi-height', () => {
  const singleton = mysqlHistogramStats({
    'histogram-type': 'singleton',
    'null-values': 0.1,
    buckets: [
      ['base64:type254:YQ==', 0.3],
      ['base64:type254:Yg==', 0.9],
    ],
  })
  assertEquals(singleton, {
    nullFraction: 0.1,
    distinct: 2,
    min: 'a',
    max: 'b',
    top: [
      { value: 'b', fraction: 0.6000000000000001 },
      { value: 'a', fraction: 0.3 },
    ],
  })
  const height = mysqlHistogramStats({
    'histogram-type': 'equi-height',
    buckets: [
      [1, 10, 0.5, 10],
      [11, 40, 1, 25],
    ],
  })
  assertEquals(height, { nullFraction: 0, distinct: 35, min: 1, max: 40 })
})
