// Hover info of the editor: what the name under the pointer refers to
import { test } from 'bun:test'
import { assertEquals } from './assert.ts'
import { hoverTarget } from '../app/utils/sql-hover.ts'
import type { SchemaModel } from '../app/utils/sql-scope.ts'

const model: SchemaModel = {
  defaultSchema: 'public',
  tables: {
    public: { customers: ['id', 'email', 'name'] },
    sales: { orders: ['id', 'customer_id', 'total'] },
  },
  foreignKeys: [],
  functions: [],
}

/** The target at `|`. */
const at = (sql: string) => hoverTarget(sql.replace('|', ''), sql.indexOf('|'), 'postgres', model)

test('hover: tables, aliases and derived tables', () => {
  assertEquals(at('select * from sales.ord|ers o'), {
    kind: 'table',
    schema: 'sales',
    name: 'orders',
    from: 14,
    to: 26,
  })
  assertEquals(at('select o|.total from sales.orders o'), {
    kind: 'table',
    schema: 'sales',
    name: 'orders',
    from: 7,
    to: 8,
  })
  assertEquals(at('with t as (select id, email from customers) select * from t| where true'), {
    kind: 'derived',
    name: 't',
    columns: ['id', 'email'],
    from: 58,
    to: 59,
  })
  assertEquals(at('select * from CUSTOM|ERS')?.kind, 'table')
})

test('hover: columns, qualified or by the tables in scope', () => {
  assertEquals(at('select o.tot|al from sales.orders o'), {
    kind: 'column',
    name: 'total',
    sources: [{ schema: 'sales', table: 'orders' }],
    from: 9,
    to: 14,
  })
  assertEquals(at('select em|ail from customers')?.kind, 'column')
  // Ambiguous: every table that has it.
  assertEquals(at('select i|d from customers c join sales.orders o on true'), {
    kind: 'column',
    name: 'id',
    sources: [
      { schema: 'public', table: 'customers' },
      { schema: 'sales', table: 'orders' },
    ],
    from: 7,
    to: 9,
  })
  assertEquals(at('with t as (select id from customers) select i|d from t'), {
    kind: 'column',
    name: 'id',
    sources: [{ derived: 't' }],
    from: 44,
    to: 46,
  })
})

test('hover: nothing on keywords, functions, unknown names and outside names', () => {
  assertEquals(at('sel|ect * from customers'), undefined)
  assertEquals(at('select cou|nt(*) from customers'), undefined)
  assertEquals(at('select * from nowh|ere'), undefined)
  assertEquals(at('select x.y| from customers'), undefined)
  assertEquals(at("select 'em|ail' from customers"), undefined)
})
