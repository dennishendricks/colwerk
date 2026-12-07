// Request validation of the compare routes (server/utils/compare.ts), with the Nitro auto-imports stubbed
import { test } from 'bun:test'
import { assertEquals } from './assert.ts'
import { httpErrorOf, serverGlobals } from './helpers.ts'

serverGlobals({ pg1: { dialect: 'postgres' }, pg2: { dialect: 'postgres' }, my: { dialect: 'mysql' } })

// Through a variable, so that type checking (tsconfig.bun.json) does not follow it into the Nitro sources.
const path = '../server/utils/compare.ts'
const { compareDialect, parseSchemaRef, parseTableRef, parseKeys, parsePath } = (await import(path)) as {
  compareDialect(sourceId: string, targetId: string, supported: readonly string[]): Promise<string>
  parseSchemaRef(value: unknown): Record<string, unknown>
  parseTableRef(value: unknown): Record<string, unknown>
  parseKeys(keys: unknown): string[] | undefined
  parsePath(path: unknown): string | undefined
}

test('both connections must use the same, supported engine', async () => {
  assertEquals(await compareDialect('pg1', 'pg2', ['postgres', 'mysql']), 'postgres')
  const mixed = await httpErrorOf(() => compareDialect('pg1', 'my', ['postgres', 'mysql']))
  assertEquals([mixed.statusCode, mixed.data], [400, { key: 'compareDialects' }])
  const unsupported = await httpErrorOf(() => compareDialect('pg1', 'pg2', ['mysql']))
  assertEquals([unsupported.statusCode, unsupported.data], [400, { key: 'compareUnsupported' }])
})

test('schema and table references need their names; an empty database is the default', async () => {
  assertEquals(parseSchemaRef({ connectionId: 'pg1', schema: 'public', database: '' }), {
    connectionId: 'pg1',
    database: undefined,
    schema: 'public',
  })
  assertEquals(parseTableRef({ connectionId: 'pg1', schema: 'public', table: 't', database: 'db2' }), {
    connectionId: 'pg1',
    database: 'db2',
    schema: 'public',
    table: 't',
  })
  assertEquals((await httpErrorOf(() => parseSchemaRef(undefined))).message, 'connectionId is required')
  assertEquals(
    (await httpErrorOf(() => parseSchemaRef({ connectionId: 'pg1', schema: '' }))).message,
    'schema is required',
  )
  assertEquals(
    (await httpErrorOf(() => parseTableRef({ connectionId: 'pg1', schema: 's' }))).message,
    'table is required',
  )
  assertEquals((await httpErrorOf(() => parseTableRef(undefined))).statusCode, 400)
  assertEquals(
    (await httpErrorOf(() => parseSchemaRef({ connectionId: 'pg1', schema: 's', database: 1 }))).message,
    'Invalid database',
  )
})

test('keys are an optional list of column names', async () => {
  assertEquals(parseKeys(undefined), undefined)
  assertEquals(parseKeys([]), [])
  assertEquals(parseKeys(['id', 'tenant']), ['id', 'tenant'])
  for (const invalid of ['id', [1], null]) {
    assertEquals((await httpErrorOf(() => parseKeys(invalid))).message, 'keys must be a list of column names')
  }
})

test('the report path is optional and must be absolute', async () => {
  assertEquals(parsePath(undefined), undefined)
  assertEquals(parsePath('/tmp/report.html'), '/tmp/report.html')
  for (const invalid of ['report.html', '', 1, null]) {
    assertEquals((await httpErrorOf(() => parsePath(invalid))).message, 'path must be an absolute path')
  }
})
