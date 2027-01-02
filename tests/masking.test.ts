// PII masking of result columns (core/mcp/masking.ts): rules, column lists, methods and the reference check of MCP queries
import { test } from 'bun:test'
import { assert, assertEquals } from './assert.ts'
import {
  createMasker,
  defaultMaskRules,
  type MaskOptions,
  maskingSink,
  maskMethodOf,
  maskViolation,
  normalizeName,
  parseMaskRules,
} from '../core/mcp/masking.ts'
import type { CellValue, ResultColumn } from '../core/types/index.ts'

const options = (extra: Partial<MaskOptions> = {}): MaskOptions => ({
  rules: defaultMaskRules,
  hash: (text) => `h(${text})`,
  ...extra,
})

test('masking: built-in patterns match common PII column names and leave others alone', () => {
  const method = (name: string) => maskMethodOf(name, options())
  assertEquals(method('email'), 'partial')
  assertEquals(method('customerEmail'), 'partial')
  assertEquals(method('E_MAIL_ADRESSE'), 'partial')
  assertEquals(method('phone_number'), 'partial')
  assertEquals(method('tel'), 'partial')
  assertEquals(method('hotel'), undefined)
  for (const name of ['mobil1', 'mobil_1', 'Mobil2', 'fax1', 'fax_1', 'tel_2_privat', 'phone1']) {
    assertEquals(method(name), 'partial', name)
  }
  assertEquals(method('telemetry'), undefined)
  assertEquals(method('firstName'), 'redact')
  assertEquals(method('nachname'), 'redact')
  assertEquals(method('street'), 'redact')
  assertEquals(method('plz'), 'redact')
  assertEquals(method('zip_code'), 'redact')
  assertEquals(method('date_of_birth'), 'redact')
  assertEquals(method('iban'), 'partial')
  for (const name of ['kredit', 'kreditkarte', 'kreditor_nr', 'credit_limit', 'creditCardNumber', 'customer_credit']) {
    assertEquals(method(name), 'partial', name)
  }
  assertEquals(method('accredited'), undefined)
  assertEquals(method('ip_address'), 'hash')
  assertEquals(method('password_hash'), 'null')
  assertEquals(method('name'), undefined)
  assertEquals(method('product_name'), undefined)
  assertEquals(method('id'), undefined)
  assertEquals(method('description'), undefined)
  assertEquals(normalizeName('firstName'), 'first_name')
})

test('masking: German and abbreviated column names', () => {
  const rules = defaultMaskRules.map((r) => ({ ...r, enabled: true }))
  const rule = (name: string) => rules.find((r) => maskMethodOf(name, { rules: [r] }))?.id
  const expected: Record<string, string> = {
    Geburtsdatum: 'birthDate',
    geb_dat: 'birthDate',
    gebtag: 'birthDate',
    geb: 'birthDate',
    bday: 'birthDate',
    'E-Mail': 'email',
    mail: 'email',
    telnr: 'phone',
    mobilnummer: 'phone',
    fon: 'phone',
    familienname: 'personName',
    kontoinhaber: 'personName',
    adresszusatz: 'address',
    hausnr: 'address',
    postleitzahl: 'postalCode',
    blz: 'bankAccount',
    cvv: 'bankAccount',
    steuernummer: 'nationalId',
    versichertennummer: 'nationalId',
    kfz_kennzeichen: 'nationalId',
    geschlecht: 'sensitive',
    konfession: 'sensitive',
    staatsangehörigkeit: 'sensitive',
    kennwort: 'credentials',
    pin: 'credentials',
    mac_address: 'ip',
    latitude: 'location',
  }
  for (const [name, id] of Object.entries(expected)) assertEquals(rule(name), id, name)
  for (const name of ['gebuehr', 'mail_sent', 'kennzeichen', 'spin', 'structure', 'lateral', 'location_id', 'city']) {
    assertEquals(rule(name), undefined, name)
  }
  // Off by default.
  assertEquals(maskMethodOf('latitude', { rules: defaultMaskRules }), undefined)
})

test('masking: column lists override the patterns; qualified exemptions need a known source', () => {
  assertEquals(maskMethodOf('notes', options({ columns: ['notes'] })), 'redact')
  assertEquals(maskMethodOf('notes', options({ columns: ['crm.customers.notes'] })), 'redact')
  assertEquals(maskMethodOf('email', options({ exempt: ['email'] })), undefined)
  assertEquals(maskMethodOf('email', options({ exempt: ['support.email'] })), 'partial')
  assertEquals(
    maskMethodOf('email', options({ exempt: ['support.email'], source: { schema: 'public', table: 'support' } })),
    undefined,
  )
  assertEquals(
    maskMethodOf(
      'notes',
      options({ columns: ['crm.customers.notes'], source: { schema: 'public', table: 'customers' } }),
    ),
    undefined,
  )
})

test('masking: parseMaskRules keeps built-in patterns, stored choices and valid custom rules', () => {
  const rules = parseMaskRules([
    { id: 'email', pattern: 'x', method: 'hash', enabled: false },
    { id: 'c1', pattern: 'kunden_?nr', method: 'hash', enabled: true },
    { id: 'c2', pattern: '(', method: 'redact', enabled: true },
    { id: 'c3', pattern: 'x', method: 'scramble', enabled: true },
  ])
  const email = rules.find((r) => r.id === 'email')!
  assertEquals([email.pattern, email.method, email.enabled], ['e_?mail|^mail$', 'hash', false])
  assertEquals(rules.length, defaultMaskRules.length + 1)
  assertEquals(rules.at(-1), { id: 'c1', pattern: 'kunden_?nr', method: 'hash', enabled: true })
  // Custom rules are checked before built-in ones.
  assertEquals(maskMethodOf('Kundennr', { rules }), 'hash')
  assertEquals(parseMaskRules('nope'), defaultMaskRules)
})

test('masking: methods, null values, nested objects and whole rows', () => {
  const columns: ResultColumn[] = [
    { name: 'id', type: 'int4' },
    { name: 'email', type: 'text' },
    { name: 'last_name', type: 'text' },
    { name: 'iban', type: 'text' },
    { name: 'ip', type: 'inet' },
    { name: 'password', type: 'text' },
    { name: 'profile', type: 'jsonb' },
    { name: 'c', type: 'record' },
  ]
  const masker = createMasker(columns, options())
  assertEquals(masker.masked, ['email', 'last_name', 'iban', 'ip', 'password', 'c'])
  assertEquals(masker.columns[0], { name: 'id', type: 'int4' })
  assertEquals(masker.columns[4], { name: 'ip', type: 'text' })
  assertEquals(masker.columns[5], { name: 'password', type: 'text' })
  const row: CellValue[] = [
    1,
    'jane.doe@example.com',
    'Doe',
    'DE89370400440532013000',
    '10.0.0.1',
    'secret',
    { plan: 'pro', contact: { phone: '+49 30 1234567' } },
    '(1,jane.doe@example.com)',
  ]
  assertEquals(masker.mask([row])[0], [
    1,
    'j***@example.com',
    '***',
    '***3000',
    'h(10.0.0.1)',
    null,
    { plan: 'pro', contact: { phone: '***4567' } },
    '***',
  ])
  assertEquals(masker.mask([[2, null, null, null, null, null, null, null]])[0], [
    2,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
  ])
})

test('masking: maskingSink masks the rows and reports the masked columns', async () => {
  const written: CellValue[][] = []
  let header: ResultColumn[] = []
  let masked: string[] = []
  const sink = maskingSink(
    { columns: (c: ResultColumn[]) => void (header = c), rows: async (r: CellValue[][]) => void written.push(...r) },
    options(),
    (m) => (masked = m),
  )
  sink.columns([
    { name: 'id', type: 'int' },
    { name: 'surname', type: 'text' },
  ])
  await sink.rows([[1, 'Doe']])
  assertEquals(header, [
    { name: 'id', type: 'int' },
    { name: 'surname', type: 'text' },
  ])
  assertEquals(written, [[1, '***']])
  assertEquals(masked, ['surname'])
})

test('masking: maskViolation refuses masked columns and whole-row functions', () => {
  const check = (sql: string) => maskViolation(sql, 'postgres', options())
  assertEquals(check('select id, created_at from customer_addresses'), undefined)
  assertEquals(check('select count(*) from customers'), undefined)
  assertEquals(check("select id from customers where note = 'email'"), undefined)
  assert(check('select email as x from customers')?.includes('email'))
  assert(check("select count(*) from customers where c.email like 'a%'")?.includes('email'))
  assert(check('select lower("Email") from customers')?.includes('Email'))
  assert(check('select row_to_json(c) from customers c')?.includes('whole rows'))
  assert(maskViolation('select * from t for json path', 'mssql', options())?.includes('whole rows'))
  assertEquals(check('select id from customers'), undefined)
  assert(check('select u::text from users u')?.includes('whole rows'))
})

test('masking: maskViolation sees masked columns after FROM that names no table', () => {
  const cases: [string, Parameters<typeof maskViolation>[1]][] = [
    ['select trim(both from email) as x from customers', 'postgres'],
    ['select trim(from email) as x from customers', 'mysql'],
    ["select TRIM(LEADING ' ' FROM c.email) x from customers c", 'oracle'],
    ['select trim(/* */ both from "email") as x from customers', 'duckdb'],
    ["select trim((select ',') from email) as x from customers", 'postgres'],
    ['select extract(year from birth_date) as y from customers', 'postgres'],
    ['select coalesce(extract(year from (birth_date)), 0) from customers', 'postgres'],
    ['select substring(x from email) from customers', 'postgres'],
    ['select id from customers where note is distinct from email', 'postgres'],
    ['select note is not distinct from email as x from customers', 'postgres'],
    ['select x from customers array join email as x', 'clickhouse'],
  ]
  for (const [sql, d] of cases) assert(maskViolation(sql, d, options())?.includes('masked columns'), sql)
  for (const sql of [
    'select extract(year from created_at) from customers',
    'select trim(both from note) from customers',
    'select id from (select id from email) s',
    'select id from ((select id from t) union (select id from email)) s',
    'select (select max(id) from email) from customers',
    'with x as (select id from email) select id from x',
    'select id from customers where note is distinct from plan',
  ]) {
    assertEquals(maskViolation(sql, 'postgres', options()), undefined, sql)
  }
})

test('masking: maskViolation refuses * that can return columns under other names', () => {
  const cases: [string, Parameters<typeof maskViolation>[1]][] = [
    ["select 'a' as x, 'b' as y where false union all select * from customers", 'postgres'],
    ["select 'a' x, 'b' y UNION /* */ SELECT DISTINCT * from customers", 'sqlite'],
    ["select 'a' x, 'b' y union select c.* from customers c", 'mysql'],
    ["select 'a' x, 'b' y union /*! all */ select * from customers", 'mysql'],
    ["select 'a' x, 'b' y union all (((select * from customers)))", 'postgres'],
    ["(select 'a' x, 'b' y) union all select top 5 * from customers", 'mssql'],
    ["select 'a' x, 'b' y union all select id, * from customers", 'duckdb'],
    ["select 'a' x, 'b' y intersect select * from customers", 'postgres'],
    ["select 'a' x, 'b' y except all select * from customers", 'postgres'],
    ["select 'a' x, 'b' y from dual minus select * from customers", 'oracle'],
    ["select 'a' x, 'b' y union all select * exclude (id) from customers", 'duckdb'],
    ["select 'a' x, 'b' y union all select columns('.*') from customers", 'duckdb'],
    ["select 'a' x, 'b' y union all select *columns('.*') from customers", 'duckdb'],
    ["select 'a' x, 'b' y union all from customers", 'duckdb'],
    ["select 'a' x, 'b' y union all table customers", 'postgres'],
    ["select s.x from (select 'a' x, 'b' y union all select * from customers) s", 'postgres'],
    ["with r as (select 'a' x, 'b' y union all select * from customers) select x from r", 'postgres'],
    ['with t(a, b) as (select * from customers) select b from t', 'postgres'],
    ['WITH RECURSIVE "t" ("a", "b") AS NOT MATERIALIZED (SELECT * FROM customers) SELECT b FROM t', 'postgres'],
    ['with u as (select 1), t(a, b) as (select * from customers) select b from t', 'mssql'],
    ['with t(a, b) as (table customers) select b from t', 'postgres'],
    ['with t(a, b) as (from customers) select b from t', 'duckdb'],
    ['select b from (select * from customers) s(a, b)', 'postgres'],
    ['select b from (select * from customers) as s(a, b)', 'mssql'],
    ['with t as (select * from customers) select b from t as u(a, b)', 'postgres'],
    ['select b from customers c(a, b)', 'postgres'],
    ['select b from customers as c(a, b)', 'duckdb'],
    ['select b from public.customers c(a, b)', 'postgres'],
    ['select b from plans p join customers c(a, b) on true', 'postgres'],
    ['select b from plans p, customers c(a, b)', 'postgres'],
    ['select b from (customers c(a, b) cross join plans)', 'postgres'],
    ['select b from (customers cross join plans) j(a, b)', 'postgres'],
    ['select b from (customers cross join plans) as j(a, b)', 'postgres'],
  ]
  for (const [sql, d] of cases) assert(maskViolation(sql, d, options())?.includes('other names'), `${d}: ${sql}`)
})

test('masking: maskViolation allows * and column alias lists that rename nothing of a table', () => {
  const cases: [string, Parameters<typeof maskViolation>[1]][] = [
    ['select * from customers', 'postgres'],
    ['select * from (select * from customers) s', 'postgres'],
    ['select * from customers union all select id, plan from t', 'postgres'],
    ['select id from a union all select count(*) from b', 'postgres'],
    ['select id from a union all select price * 2 from b', 'postgres'],
    ['select id from a union select price * qty * (1 + tax) from b', 'mysql'],
    ['select id from a union select id from b where exists (select * from c)', 'postgres'],
    ['select * except (id) from customers', 'clickhouse'],
    ['select v.a, count(*) from (values (1)) v(a) group by v.a', 'postgres'],
    ['with t(a) as (select id from customers) select a from t', 'postgres'],
    ['select u.tag from posts, unnest(posts.tags) as u(tag)', 'postgres'],
    ['select * from t where a in (b, c) and exists (select 1) or d in (e)', 'postgres'],
    ['select *, sum(x) over (w), x in (y, z) from t join u using (id) window w as (order by x)', 'postgres'],
    ['select *, (a) in (b), not coalesce(c) from (select 1) s join u on (id)', 'postgres'],
  ]
  for (const [sql, d] of cases) assertEquals(maskViolation(sql, d, options()), undefined, `${d}: ${sql}`)
})

const refused = (cases: [string, Parameters<typeof maskViolation>[1]][], reason: string) => {
  for (const [sql, d] of cases) assert(maskViolation(sql, d, options())?.includes(reason), `${d}: ${sql}`)
}

test('masking: maskViolation refuses * in a subquery used as a value', () => {
  refused(
    [
      ['select (select * from t) as x', 'postgres'],
      ['select (select t.* from t) x', 'sqlite'],
      ['select coalesce((select distinct * from t), 1) as x', 'mysql'],
      ['select ((select * from t)) as x', 'mssql'],
      ['select 1, (select * from t) as x from plans', 'postgres'],
      ['select x = (select top 1 * from t) from plans', 'mssql'],
      ['select array(select * from t) as x', 'postgres'],
      ["select 1 from plans where 'a@b.com' in (select * from t)", 'postgres'],
      ["select 1 from plans where exists (select 1) and 'a' = any (select * from t)", 'postgres'],
      ["select ((select 'a' where false) union all (select * from t)) as x", 'postgres'],
      ['with (select * from t) as x select x', 'clickhouse'],
      ['with a as (select 1), (select * from t) as x select x', 'clickhouse'],
      ['select x: (select * from t)', 'duckdb'],
      ['select (from t) as x', 'duckdb'],
      ['select (table t) as x', 'postgres'],
      ['select trim((select * from t)) as x', 'postgres'],
    ],
    'other names',
  )
})

test('masking: maskViolation refuses column expressions of DuckDB, ClickHouse and query functions', () => {
  refused(
    [
      ["select columns('em.*') as x from customers", 'duckdb'],
      ['select concat(*columns(*)) as x from customers', 'duckdb'],
      ["select COLUMNS('e') as x from customers", 'clickhouse'],
      ['select * from (unpivot customers on columns(*) into name k value v)', 'duckdb'],
      ['select * from (unpivot customers on * into name k value v)', 'duckdb'],
      ['select * from customers unpivot (v for k in (columns(*)))', 'duckdb'],
      ['select value from (pivot_longer customers on columns(*))', 'duckdb'],
      ['select max as x from (summarize customers)', 'duckdb'],
      ['select #1 as x from customers', 'duckdb'],
      ["select x from query('select email as x from customers')", 'duckdb'],
      ['select x from "query"(\'select email as x from customers\')', 'duckdb'],
      ["select x from system.main.query('select email as x from customers')", 'duckdb'],
      ["select * from query_table('customers')", 'duckdb'],
      ["select query_to_xml('select email as x from customers', true, false, '')", 'postgres'],
      ["select x from dblink('', 'select email from customers') as t(x text)", 'postgres'],
      ["select x from openquery(srv, 'select email as x from customers')", 'mssql'],
      ["select dbms_xmlgen.getxml('select email as x from customers') from dual", 'oracle'],
    ],
    'other names',
  )
})

test('masking: maskViolation refuses renamed and wrapped stars', () => {
  refused(
    [
      ['select * as x from customers', 'duckdb'],
      ['select * x from customers', 'duckdb'],
      ['select * as "x" from customers', 'duckdb'],
      ['from customers select * as x', 'duckdb'],
      ['select x from (select * as x from customers)', 'duckdb'],
      ['select x: * from customers', 'duckdb'],
      ['select x: c.* from customers c', 'duckdb'],
      ['select x: (c.*) from customers c', 'duckdb'],
      ['select c.* as x from customers c', 'duckdb'],
      ['select c.* x from customers c', 'duckdb'],
      ['select (*) as x from customers', 'duckdb'],
      ['select ((c.*)) as x from customers c', 'duckdb'],
      ["select * like 'e%' as x from customers", 'duckdb'],
      ["select * not similar to 'z' x from customers", 'duckdb'],
      ['select c.*::text from customers c', 'postgres'],
      ['select (c.*)::text from customers c', 'postgres'],
      ['select concat(c.*) from customers c', 'postgres'],
      ["select json_build_object('r', c.*) from customers c", 'postgres'],
      ["select 1 from customers c where c.*::text like 'j%'", 'postgres'],
      ["select 1 from customers c where (c.*) = ('jane')", 'postgres'],
      ["select 1 from customers c where c.* > '(j)'", 'postgres'],
      ['select tuple(*) as x from customers', 'clickhouse'],
    ],
    'other names',
  )
})

test('masking: maskViolation refuses whole rows behind a prefix alias or attribute notation', () => {
  refused(
    [
      ['select c from z: customers, c: customers', 'duckdb'],
      ['select "c" from z: customers, "c": customers', 'duckdb'],
    ],
    'whole rows',
  )
  refused([['select c.to_json as x from customers c', 'postgres']], 'whole rows')
  refused([['select t from t', 'postgres']], 'whole rows')
  refused([['select to_json(t) from t', 'postgres']], 'whole rows')
})

test('masking: maskViolation keeps ordinary stars, subqueries and columns working', () => {
  const cases: [string, Parameters<typeof maskViolation>[1]][] = [
    ['select c.*, p.id from customers c join plans p using (id)', 'postgres'],
    ['select distinct c.* from customers c', 'postgres'],
    ['select distinct on (c.id) c.* from customers c', 'postgres'],
    ['select top 5 c.* from customers c', 'mssql'],
    ['select top (5) * from customers', 'mssql'],
    ['select c.* into #copy from customers c', 'mssql'],
    ['select * from (select * from customers) s where exists (select * from plans)', 'postgres'],
    ['select * from a, (select * from b) s, lateral (select * from c) l', 'postgres'],
    ['select * from (a join (select * from b) s using (id))', 'postgres'],
    ['select * from a cross apply (select * from b) s', 'mssql'],
    ['with x as (select * from a), y as (select * from x) select * from y', 'postgres'],
    ['(select * from a) union (select id from b)', 'postgres'],
    ['select (select count(*) from plans), (select max(id) from plans) as m', 'postgres'],
    ['select count(c.*), count(distinct c.*) from customers c', 'postgres'],
    ['select count(*) as n, 2 * count(*) x from plans', 'postgres'],
    ['select a.id * 2 as x, a.id * b.id y from a, b where a.n * b.n > 1', 'duckdb'],
    ['select extract(year from created_at) * 2 as y from plans', 'duckdb'],
    ["select * exclude (id) from customers where note like 'a%'", 'duckdb'],
    ["select * like 'e%' from customers", 'duckdb'],
    ['select query, summarize, columns from log', 'postgres'],
    ['select column_name from information_schema.columns where id in (1, 2)', 'duckdb'],
  ]
  for (const [sql, d] of cases) assertEquals(maskViolation(sql, d, options()), undefined, `${d}: ${sql}`)
})
