import { test } from 'bun:test'
import { assertEquals } from './assert.ts'
import { referencedTables } from '../app/utils/sql-tables.ts'

test('referenced tables: plain, qualified, quoted, without duplicates', () => {
  const sql = `select * from orders o join sales."Order Items" i on true
    left join [dbo].[x]]y] on 1 = 1; update orders set a = 1; insert into "a.b" values (1)`
  assertEquals(referencedTables(sql, 'mssql'), [
    { name: 'orders' },
    { schema: 'sales', name: 'Order Items' },
    { schema: 'dbo', name: 'x]y' },
    { name: 'a.b' },
  ])
})

test('referenced tables: ignores strings, comments and subqueries', () => {
  assertEquals(referencedTables(`select 'from t' -- join u\nfrom (select 1) s`, 'postgres'), [])
  assertEquals(referencedTables('select * from `my db`.`t`', 'mysql'), [{ schema: 'my db', name: 't' }])
})

test('referenced tables: read from the shared tokens, so quoted keywords, file strings and names after comments', () => {
  assertEquals(referencedTables('select "from" from t', 'postgres'), [{ name: 't' }])
  assertEquals(referencedTables(`select * from 'data.csv'`, 'duckdb'), [])
  assertEquals(referencedTables('select * from /* c */ s . t join"u"on 1 = 1', 'postgres'), [
    { schema: 's', name: 't' },
    { name: 'u' },
  ])
  assertEquals(referencedTables('select * from straße', 'postgres'), [{ name: 'straße' }])
  assertEquals(referencedTables('select x$from t', 'postgres'), [])
})
