import { test } from 'bun:test'
import { assertEquals } from './assert.ts'
import { bindParams, findVariables, jsValue, type QueryParams } from '../core/sql/params.ts'

const params: QueryParams = { id: { type: 'number', value: '7' }, day: { type: 'date', value: '2024-01-02' } }

test('params: bound uses become the dialect placeholders, one parameter per use', () => {
  const sql = 'select * from t where id = ${id} or parent = ${id} and d = ${day} and x = ${other}'
  const cases: [string, string][] = [
    ['postgres', 'select * from t where id = $1 or parent = $2 and d = $3 and x = ${other}'],
    ['mysql', 'select * from t where id = ? or parent = ? and d = ? and x = ${other}'],
    ['mssql', 'select * from t where id = @p1 or parent = @p2 and d = @p3 and x = ${other}'],
    ['oracle', "select * from t where id = :p1 or parent = :p2 and d = to_date(:p3, 'YYYY-MM-DD') and x = ${other}"],
    [
      'clickhouse',
      'select * from t where id = {p1:Nullable(Int64)} or parent = {p2:Nullable(Int64)} and d = {p3:Nullable(Date32)} and x = ${other}',
    ],
  ]
  for (const [dialect, expected] of cases) {
    const bound = bindParams(sql, dialect as 'postgres', params)
    assertEquals(bound.sql, expected, dialect)
    assertEquals(
      bound.values.map((v) => v.value),
      ['7', '7', '2024-01-02'],
    )
  }
})

test('params: string literals, comments and statements without params stay as they are', () => {
  const sql = 'select \'${id}\' -- ${id}\n, /* ${id} */ "${id}"'
  assertEquals(bindParams(sql, 'postgres', params).sql, sql)
  assertEquals(bindParams('select ${id}', 'postgres').sql, 'select ${id}')
  assertEquals(
    findVariables("select '${id}', ${id}", 'postgres').map((u) => u.quoted),
    [true, false],
  )
})

test('params: positions map back to the statement with the variables', () => {
  const sql = 'select ${id} + ${id} frm x'
  const bound = bindParams(sql, 'mssql', params)
  assertEquals(bound.sql, 'select @p1 + @p2 frm x')
  assertEquals(bound.offset(bound.sql.indexOf('x')), sql.indexOf('x'))
  assertEquals(bound.offset(bound.sql.indexOf('@p2') + 1), sql.lastIndexOf('${id}'))
  assertEquals(bound.offset(3), 3)
})

test('params: timestamps without T, JavaScript values by type', () => {
  const bound = bindParams('select ${ts}', 'postgres', { ts: { type: 'timestamp', value: '2024-01-02T03:04:05' } })
  assertEquals(bound.values[0]!.value, '2024-01-02 03:04:05')
  assertEquals(jsValue({ type: 'number', value: '42' }), 42)
  assertEquals(jsValue({ type: 'number', value: '12345678901234567890.5' }), '12345678901234567890.5')
  assertEquals(jsValue({ type: 'boolean', value: 'false' }), false)
  assertEquals(jsValue({ type: 'text', value: '42' }), '42')
  assertEquals(jsValue({ type: 'date', value: null }), null)
})
