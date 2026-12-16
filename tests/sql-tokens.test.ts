// SQL tokens (core/sql/tokens.ts): column candidates and whole-row references, read by the masking check of MCP queries
import { test } from 'bun:test'
import { assertEquals } from './assert.ts'
import { columnCandidates, rowReferences, tokens } from '../core/sql/tokens.ts'

test('tokens: column candidates skip tables, qualifiers, functions, strings and comments', () => {
  assertEquals(
    columnCandidates(
      `select c.id, "e-mail", lower(x) from crm.customer_addresses c join "phones" p on p.id = c.id
       where note = 'email' -- email`,
      'postgres',
    ),
    // Keywords are candidates too; no pattern matches them.
    ['select', 'id', 'e-mail', 'x', 'from', 'c', 'join', 'p', 'on', 'id', 'id', 'where', 'note'],
  )
  assertEquals(columnCandidates('select [Email] from dbo.Kunden', 'mssql'), ['select', 'Email', 'from'])
})

test('tokens: tables and aliases used as values count as whole rows', () => {
  const rows = (sql: string, dialect: 'postgres' | 'duckdb' = 'postgres') => rowReferences(sql, dialect)
  assertEquals(rows('select u::text from users u'), ['u'])
  assertEquals(rows('select cast(u as varchar) from users as u'), ['u'])
  assertEquals(rows('select row_to_json(u) from users u'), ['u'])
  assertEquals(rows('select u::varchar from users u', 'duckdb'), ['u'])
  assertEquals(rows("select id from users u where u::text like '%@%'"), ['u'])
  assertEquals(rows('select users::text from public.users'), ['users'])
  assertEquals(rows('select public.users::text from public.users'), ['users'])
  assertEquals(rows('select s from (select * from users) s'), ['s'])
  assertEquals(rows('select b from a, b join c on c.id = b.id'), ['b'])
  assertEquals(rows('select g from generate_series(1, 3) g'), ['g'])
  // Columns, qualified columns, CTE definitions, output aliases and FROM inside functions are no rows.
  assertEquals(rows('select u.id, tag.tag, t.tag from users u join tag on true join tag t on true'), [])
  assertEquals(rows('with x as (select 1 as id) select id as u from x join users u on u.id = x.id'), [])
  assertEquals(rows('select extract(year from ts), ts from events where ts > now() order by ts'), [])
  assertEquals(rows('select count(*) from users u where u.id in (select id from users) group by u.id'), [])
})

test('tokens: quoted identifiers are marked, so they are never read as keywords', () => {
  assertEquals(tokens('select "from", [x]] y] from t', 'mssql'), [
    { text: 'select', ident: true },
    { text: 'from', ident: true, quoted: true },
    { text: ',', ident: false },
    { text: 'x] y', ident: true, quoted: true },
    { text: 'from', ident: true },
    { text: 't', ident: true },
  ])
})
