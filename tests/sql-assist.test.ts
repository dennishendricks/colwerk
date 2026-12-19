// Editor completion beyond lang-sql: columns of the tables in scope and tables of schemas loaded on demand
import { expect, test } from 'bun:test'
import { CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import { sql } from '@codemirror/lang-sql'
import { EditorState } from '@codemirror/state'
import { assistCompletion } from '../app/utils/sql-assist.ts'

const model = {
  defaultSchema: 'public',
  tables: { public: { users: null as string[] | null, orders: ['id', 'user_id'] } },
  foreignKeys: [],
  functions: [],
}
const load = {
  tables: async (s: string) => (s.toLowerCase() === 'sales' ? ['invoices', 'Lines'] : undefined),
  columns: async (_s: string, t: string) => (t === 'users' ? ['id', 'email'] : undefined),
  details: async () => ({}),
}
const source = assistCompletion(() => ({ dialect: 'postgres', model, load }))

/** Completions other than functions at `|`. */
async function at(doc: string) {
  const state = EditorState.create({ doc: doc.replace('|', ''), extensions: sql() })
  const r = (await source(new CompletionContext(state, doc.indexOf('|'), false))) as CompletionResult | null
  return r?.options.filter((o) => o.type !== 'function').map((o) => o.apply ?? o.label)
}

test('columns of the tables in scope, loaded where needed', async () => {
  expect(await at('select em| from users u join orders o on true')).toEqual(['id', 'email', 'user_id'])
  expect(await at('select * from users where em|')).toEqual(['id', 'email'])
  expect(await at('select u.| from users u')).toEqual(['id', 'email'])
})

test('tables of a schema not loaded yet or written in another case', async () => {
  expect(await at('select * from sales.|')).toEqual(['invoices', '"Lines"'])
  expect(await at('select * from SALES.inv|')).toEqual(['invoices', '"Lines"'])
  // Loaded and written as in the catalog: lang-sql lists them.
  expect(await at('select * from public.|')).toBeUndefined()
})
