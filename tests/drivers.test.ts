// Contract tests every driver must pass. Network databases come from docker-compose.yml and are
// skipped when not reachable; DuckDB and SQLite run in memory.
import { spyOn, test } from 'bun:test'
import { introspect } from '../core/engine/catalog.ts'
import { rm } from 'node:fs/promises'
import { assert, assertEquals, assertMatch, assertRejects } from './assert.ts'
import { join } from 'node:path'
import { loadDriver } from '../core/engine/registry.ts'
import { engines, sqlDialect, sqlDialects } from '../engines/index.ts'
import {
  AppError,
  type ConnectionConfig,
  DbError,
  type ForeignKeyInfo,
  type QueryResult,
  type Session,
} from '../core/types/index.ts'
import type { QueryParams } from '../core/sql/params.ts'
import { catalogKinds, reachable, tempDir, testConnections } from './helpers.ts'

/** Rows of the only result set. */
function rows(r: QueryResult) {
  assertEquals(r.resultSets.length, 1)
  return r.resultSets[0]!.rows
}

interface Case {
  config: ConnectionConfig
  setup?: string[]
  /** Must return columns big, dec, ts, bin, n. */
  values: string
  ts: string
  /** Schema containing `orders` (FK customer_id → customers.id, index orders_customer_idx). */
  schema: string
  customersSchema: string
  sleep: string
  createTemp: string
  insertSeven: string
  /** Two statements, the second returns column `b`. */
  multi: string
  /** Idempotent: comment 'Orders' on `orders`, 'Order total' on `orders.total`, fresh statistics. */
  annotate: string[]
  /** Idempotent: function `colwerk_add_so(a)` returning a + 1 (and procedure `colwerk_touch_so` where supported) in `schema`. */
  routines: string[]
  dropRoutines: string[]
  /** Statement that opens a transaction; default `begin transaction` (MySQL: `begin`). */
  begin?: string
  /** Name of the table `createTemp` creates; default `t` (SQL Server: `#t`). */
  tempTable?: string
  /**
   * Idempotent, in `schema`, as far as the engine's `schemaObjects` go: table `colwerk_obj_so` with a check `x > 0`
   * (named `colwerk_chk_so` where names are kept) and an insert trigger `colwerk_trg_so`, sequence `colwerk_seq_so`,
   * type `colwerk_mood_so` (an enum of 'a', 'b' where enums exist) and materialized view `colwerk_mv_so` if `matview`.
   */
  objects?: string[]
  dropObjects?: string[]
  matview?: boolean
}

const cases: Case[] = [
  {
    config: testConnections.postgres,
    values: `select 9007199254740993::bigint as big, 12345678901234567890.123::numeric as dec,
      '2024-01-02 03:04:05.123456'::timestamp as ts, '\\xdeadbeef'::bytea as bin, null::int as n`,
    ts: '2024-01-02T03:04:05.123456',
    schema: 'sales',
    customersSchema: 'public',
    sleep: 'select pg_sleep(30)',
    createTemp: 'create temp table t (x int)',
    insertSeven: 'insert into t select generate_series(1, 7)',
    multi: 'select 1 as a; select 2 as b',
    annotate: [
      `comment on table sales.orders is 'Orders'`,
      `comment on column sales.orders.total is 'Order total'`,
      'analyze sales.orders',
    ],
    routines: [
      `create or replace function sales.colwerk_add_so(a int) returns int language sql as 'select a + 1'`,
      `create or replace procedure sales.colwerk_touch_so() language sql as 'select 1'`,
    ],
    dropRoutines: [
      'drop function if exists sales.colwerk_add_so(int)',
      'drop procedure if exists sales.colwerk_touch_so()',
    ],
    objects: [
      'drop materialized view if exists sales.colwerk_mv_so',
      'drop table if exists sales.colwerk_obj_so',
      'create table sales.colwerk_obj_so (x int constraint colwerk_chk_so check (x > 0))',
      `create or replace function sales.colwerk_trg_fn_so() returns trigger language plpgsql as 'begin return new; end'`,
      'create trigger colwerk_trg_so before insert on sales.colwerk_obj_so for each row execute procedure sales.colwerk_trg_fn_so()',
      'create sequence if not exists sales.colwerk_seq_so',
      'drop type if exists sales.colwerk_mood_so',
      `create type sales.colwerk_mood_so as enum ('a', 'b')`,
      'create materialized view sales.colwerk_mv_so as select x from sales.colwerk_obj_so',
    ],
    dropObjects: [
      'drop materialized view if exists sales.colwerk_mv_so',
      'drop table if exists sales.colwerk_obj_so',
      'drop function if exists sales.colwerk_trg_fn_so()',
      'drop sequence if exists sales.colwerk_seq_so',
      'drop type if exists sales.colwerk_mood_so',
    ],
    matview: true,
  },
  {
    config: testConnections.mysql,
    values: `select cast(9007199254740993 as signed) as big, cast(12345678901234567890.123 as decimal(30,3)) as \`dec\`,
      cast('2024-01-02 03:04:05.123456' as datetime(6)) as ts, unhex('deadbeef') as bin, null as n`,
    ts: '2024-01-02T03:04:05.123456',
    schema: 'dbm',
    customersSchema: 'dbm',
    sleep: 'select sleep(30)',
    createTemp: 'create temporary table t (x int)',
    insertSeven: 'insert into t select seq from seq_1_to_7',
    multi: 'select 1 as a; select 2 as b',
    annotate: [
      `alter table orders comment = 'Orders'`,
      `alter table orders modify total decimal(12, 2) not null comment 'Order total'`,
      'analyze table orders',
    ],
    routines: [
      'drop function if exists colwerk_add_so',
      'create function colwerk_add_so(a int) returns int deterministic return a + 1',
      'drop procedure if exists colwerk_touch_so',
      'create procedure colwerk_touch_so() select 1',
    ],
    dropRoutines: ['drop function if exists colwerk_add_so', 'drop procedure if exists colwerk_touch_so'],
    // Sequences: MariaDB only.
    objects: [
      'drop table if exists colwerk_obj_so',
      'create table colwerk_obj_so (x int, constraint colwerk_chk_so check (x > 0))',
      'create trigger colwerk_trg_so before insert on colwerk_obj_so for each row set new.x = new.x',
      'create sequence if not exists colwerk_seq_so',
    ],
    dropObjects: ['drop table if exists colwerk_obj_so', 'drop sequence if exists colwerk_seq_so'],
  },
  {
    config: testConnections.mssql,
    values: `select cast(9007199254740993 as bigint) as big, cast(12345678901234567890.123 as decimal(38,3)) as dec,
      cast('2024-01-02 03:04:05.123' as datetime2(3)) as ts, 0xDEADBEEF as bin, null as n`,
    ts: '2024-01-02T03:04:05.123',
    schema: 'sales',
    customersSchema: 'dbo',
    sleep: `waitfor delay '00:00:30'`,
    createTemp: 'create table #t (x int)',
    insertSeven: 'insert into #t select value from generate_series(1, 7)',
    multi: 'select 1 as a; select 2 as b',
    annotate: [
      `if not exists (select 1 from sys.extended_properties where major_id = object_id('sales.orders') and minor_id = 0)
         exec sp_addextendedproperty 'MS_Description', 'Orders', 'SCHEMA', 'sales', 'TABLE', 'orders'`,
      `if not exists (select 1 from sys.extended_properties where major_id = object_id('sales.orders') and minor_id = columnproperty(object_id('sales.orders'), 'total', 'ColumnId'))
         exec sp_addextendedproperty 'MS_Description', 'Order total', 'SCHEMA', 'sales', 'TABLE', 'orders', 'COLUMN', 'total'`,
    ],
    routines: [
      'create or alter function sales.colwerk_add_so(@a int) returns int as begin return @a + 1 end',
      'create or alter procedure sales.colwerk_touch_so as select 1',
    ],
    dropRoutines: ['drop function if exists sales.colwerk_add_so', 'drop procedure if exists sales.colwerk_touch_so'],
    objects: [
      'drop table if exists sales.colwerk_obj_so',
      'create table sales.colwerk_obj_so (x int constraint colwerk_chk_so check (x > 0))',
      'create trigger sales.colwerk_trg_so on sales.colwerk_obj_so after insert as set nocount on',
      'drop sequence if exists sales.colwerk_seq_so',
      'create sequence sales.colwerk_seq_so',
      'drop type if exists sales.colwerk_mood_so',
      'create type sales.colwerk_mood_so from nvarchar(20)',
    ],
    dropObjects: [
      'drop table if exists sales.colwerk_obj_so',
      'drop sequence if exists sales.colwerk_seq_so',
      'drop type if exists sales.colwerk_mood_so',
    ],
  },
  {
    config: { id: 'duck-test', name: 'duck', dialect: 'duckdb', file: ':memory:' },
    setup: [
      'create schema sales',
      'create table sales.customers (id bigint primary key, email varchar unique)',
      'create table sales.orders (id bigint primary key, customer_id bigint references sales.customers(id), total decimal(12,2))',
      'create index orders_customer_idx on sales.orders(customer_id)',
      'create view sales.order_totals as select customer_id, sum(total) as total from sales.orders group by 1',
      'insert into sales.customers select i, i::varchar from range(1, 201) t(i)',
      'insert into sales.orders select i, 1 + i % 200, i * 1.37 from range(1, 50001) t(i)',
    ],
    values: `select 9007199254740993::bigint as big, 12345678901234567890.123::decimal(38,3) as dec,
      timestamp '2024-01-02 03:04:05.123456' as ts, '\\xDE\\xAD\\xBE\\xEF'::blob as bin, null as n`,
    ts: '2024-01-02T03:04:05.123456',
    schema: 'sales',
    customersSchema: 'sales',
    sleep: 'select count(*) from range(100000000000) a',
    createTemp: 'create temp table t (x int)',
    insertSeven: 'insert into t select * from range(7)',
    multi: 'select 1 as a; select 2 as b',
    annotate: [`comment on table sales.orders is 'Orders'`, `comment on column sales.orders.total is 'Order total'`],
    routines: ['create or replace macro sales.colwerk_add_so(a) as a + 1'],
    dropRoutines: ['drop macro if exists sales.colwerk_add_so'],
    objects: [
      'drop table if exists sales.colwerk_obj_so',
      'create table sales.colwerk_obj_so (x int check (x > 0))',
      'create sequence if not exists sales.colwerk_seq_so',
      'drop type if exists sales.colwerk_mood_so',
      `create type sales.colwerk_mood_so as enum ('a', 'b')`,
    ],
    dropObjects: [
      'drop table if exists sales.colwerk_obj_so',
      'drop sequence if exists sales.colwerk_seq_so',
      'drop type if exists sales.colwerk_mood_so',
    ],
  },
  {
    config: testConnections.oracle,
    values: `select 9007199254740993 as "big", 12345678901234567890.123 as "dec",
      timestamp '2024-01-02 03:04:05.123456' as "ts", hextoraw('deadbeef') as "bin", null as "n"`,
    // Thin mode reads timestamps as JavaScript dates: milliseconds.
    ts: '2024-01-02T03:04:05.123',
    schema: 'DBM',
    customersSchema: 'DBM',
    // DBMS_SESSION.SLEEP only notices the break when it ends.
    sleep: 'select count(*) from all_objects a, all_objects b, all_objects c',
    createTemp: 'create private temporary table ora$ptt_t (x int) on commit preserve definition',
    insertSeven: 'insert into ora$ptt_t select level from dual connect by level <= 7',
    multi: 'select 1 as "a"; select 2 as "b"',
    annotate: [
      `comment on table dbm.orders is 'Orders'`,
      `comment on column dbm.orders.total is 'Order total'`,
      `begin dbms_stats.gather_table_stats('DBM', 'ORDERS'); end;`,
    ],
    routines: [
      'create or replace function dbm.colwerk_add_so(a number) return number as begin return a + 1; end;',
      'create or replace procedure dbm.colwerk_touch_so as begin null; end;',
    ],
    dropRoutines: ['drop function dbm.colwerk_add_so', 'drop procedure dbm.colwerk_touch_so'],
    begin: 'set transaction read write',
    tempTable: 'ora$ptt_t',
    objects: [
      'drop materialized view if exists dbm.colwerk_mv_so',
      'drop table if exists dbm.colwerk_obj_so',
      'create table dbm.colwerk_obj_so (x number constraint colwerk_chk_so check (x > 0))',
      'create or replace trigger dbm.colwerk_trg_so before insert on dbm.colwerk_obj_so for each row begin null; end;',
      'create sequence if not exists dbm.colwerk_seq_so',
      'create materialized view dbm.colwerk_mv_so as select x from dbm.colwerk_obj_so',
    ],
    dropObjects: [
      'drop materialized view if exists dbm.colwerk_mv_so',
      'drop table if exists dbm.colwerk_obj_so',
      'drop sequence if exists dbm.colwerk_seq_so',
    ],
    matview: true,
  },
  {
    config: { id: 'sqlite-test', name: 'sqlite', dialect: 'sqlite', file: ':memory:' },
    setup: [
      'create table customers (id integer primary key, email text unique)',
      'create table orders (id integer primary key, customer_id integer references customers(id), total decimal(12,2))',
      'create index orders_customer_idx on orders(customer_id)',
      'create view order_totals as select customer_id, sum(total) as total from orders group by 1',
      'insert into customers with recursive s(i) as (select 1 union all select i + 1 from s where i < 200) select i, i from s',
      'insert into orders with recursive s(i) as (select 1 union all select i + 1 from s where i < 50000) select i, 1 + i % 200, i * 1.37 from s',
    ],
    // No decimal or timestamp types: such values are stored as text (or as a lossy REAL).
    values: `select 9007199254740993 as big, '12345678901234567890.123' as dec, '2024-01-02T03:04:05.123456' as ts, x'deadbeef' as bin, null as n`,
    ts: '2024-01-02T03:04:05.123456',
    schema: 'main',
    customersSchema: 'main',
    sleep: 'with recursive c(x) as (select 1 union all select x + 1 from c where x < 100000000) select count(*) from c',
    createTemp: 'create temp table t (x int)',
    insertSeven:
      'insert into t with recursive s(i) as (select 1 union all select i + 1 from s where i < 7) select i from s',
    multi: 'select 1 as a; select 2 as b',
    // No comments on tables and columns, no stored routines.
    annotate: ['analyze'],
    routines: [],
    dropRoutines: [],
    objects: [
      'drop table if exists colwerk_obj_so',
      'create table colwerk_obj_so (x int)',
      'create trigger colwerk_trg_so after insert on colwerk_obj_so begin select 1; end',
    ],
    dropObjects: ['drop table if exists colwerk_obj_so'],
  },
]

for (const c of cases) {
  const name = c.config.dialect
  const ignore = c.config.host ? !(await reachable(c.config)) : false
  let shared: Session | undefined
  // Oracle folds unquoted names to upper case: the expected names of the tables the tests query unquoted.
  const n = (identifier: string) => (name === 'oracle' ? identifier.toUpperCase() : identifier)

  async function session(): Promise<Session> {
    if (!shared) {
      shared = await (await loadDriver(c.config.dialect)).connect(c.config)
      for (const stmt of c.setup ?? []) await shared.execute(stmt, { rowLimit: 1 })
    }
    return shared
  }

  test.skipIf(ignore || !sqlDialects[sqlDialect(c.config.dialect)].summarize)(`${name}: summarize`, async () => {
    const d = sqlDialects[sqlDialect(c.config.dialect)]
    const sql = d.summarize!(`with t(x) as (values (1), (2), (null)) select x from t order by x;`)
    const set = (await (await session()).execute(sql, { rowLimit: 10 })).resultSets[0]!
    const row = (name: string) => set.rows[0]![set.columns.findIndex((col) => col.name === name)]
    assertEquals([row('column_name'), String(row('min')), String(row('max'))], ['x', '1', '2'])
  })

  test.skipIf(ignore)(`${name}: unified value model`, async () => {
    const r = (await (await session()).execute(c.values, { rowLimit: 10 })).resultSets[0]!
    assertEquals(
      r.columns.map((col) => col.name),
      ['big', 'dec', 'ts', 'bin', 'n'],
    )
    const [big, dec, ts, bin, n] = r.rows[0]!
    assertEquals(big, '9007199254740993')
    assertEquals(dec, '12345678901234567890.123')
    assertEquals(ts, c.ts)
    assertEquals(String(bin).toLowerCase(), '0xdeadbeef')
    assertEquals(n, null)
  })

  test.skipIf(ignore)(`${name}: row limit`, async () => {
    const s = await session()
    const r = (await s.execute(`select * from ${c.schema}.orders`, { rowLimit: 100 })).resultSets[0]!
    assertEquals(r.rows.length, 100)
    assert(r.truncated)
    const exact = (await s.execute(`select * from ${c.schema}.orders where id <= 5`, { rowLimit: 5 })).resultSets[0]!
    assertEquals(exact.rows.length, 5)
    assertEquals(exact.truncated, false)
    // The session stays usable after a truncated read.
    assertEquals(String(rows(await s.execute('select 1 as x', { rowLimit: 10 }))[0]), '1')
  })

  test.skipIf(ignore)(`${name}: session state, DML, multiple statements, errors`, async () => {
    const s = await session()
    await s.execute(c.createTemp, { rowLimit: 1 })
    const ins = await s.execute(c.insertSeven, { rowLimit: 1 })
    if (name !== 'duckdb') assertEquals(ins.affectedRows, 7)
    const tableName = c.tempTable ?? (name === 'mssql' ? '#t' : 't')
    assertEquals(
      rows(await s.execute(`select count(*) as n from ${tableName}`, { rowLimit: 1 }))[0]![0]!.toString(),
      '7',
    )
    const multi = await s.execute(c.multi, { rowLimit: 10 })
    assertEquals(
      multi.resultSets.map((r) => r.columns.map((col) => col.name)),
      [['a'], ['b']],
    )
    // A truncated result set neither cuts off nor skips the statements after it.
    const first = `select * from ${c.schema}.orders`
    const last = `select count(*) as n from ${tableName}`
    const scriptSql = `${first}; ${c.insertSeven}; ${last}`
    const script = await s.execute(scriptSql, { rowLimit: 10 })
    assertEquals(script.resultSets.length, 2)
    assertEquals(script.resultSets[0]!.rows.length, 10)
    assert(script.resultSets[0]!.truncated)
    assertEquals(script.resultSets[1]!.rows[0]![0]!.toString(), '14')
    // Result sets say which statement produced them; MySQL and SQL Server send the script as one batch.
    const located = script.resultSets.map((r) => r.statement && scriptSql.slice(r.statement.from, r.statement.to))
    assertEquals(located, name === 'mysql' || name === 'mssql' ? [undefined, undefined] : [first, last])
    const single = (await s.execute(`  select 1 as x ;`, { rowLimit: 10 })).resultSets[0]!.statement!
    assertEquals(`  select 1 as x ;`.slice(single.from, single.to), 'select 1 as x')
    await assertRejects(() => s.execute('select * from does_not_exist', { rowLimit: 1 }))
    assertEquals(String(rows(await s.execute('select 1 as x', { rowLimit: 10 }))[0]), '1')
  })

  test.skipIf(ignore)(`${name}: error position`, async () => {
    const s = await session()
    // [script, text from the reported position on]; MSSQL only reports the line (position: its first non-blank character).
    const errors: [string, string][] = [
      ['select 1 frm x', name === 'mssql' ? 'select 1 frm x' : 'x'],
      ['select 1;\n  select 2 frm x', name === 'mssql' ? 'select 2 frm x' : 'x'],
    ]
    if (name === 'mssql') errors.push(['select 1\nGO\n  select 2 frm x', 'select 2 frm x'])
    for (const [sql, rest] of errors) {
      const err = await assertRejects(() => s.execute(sql, { rowLimit: 1 }), DbError)
      assertEquals(err.position, sql.length - rest.length, sql)
    }
  })

  test.skipIf(ignore)(`${name}: bound parameters`, async () => {
    const s = await session()
    const params: QueryParams = {
      t: { type: 'text', value: "it's ${t}" },
      n: { type: 'number', value: '41' },
      z: { type: 'text', value: null },
      d1: { type: 'date', value: '2024-01-02' },
      d2: { type: 'date', value: '2024-01-03' },
    }
    const dual = name === 'mysql' || name === 'oracle' ? ' from dual' : ''
    const values = rows(
      await s.execute(`select \${t} as t, \${n} + 1 as n, \${z} as z, '\${t}' as q${dual}`, { rowLimit: 1, params }),
    )
    assertEquals(
      values[0]!.map((v) => (v === null ? null : String(v))),
      ["it's ${t}", '42', null, '${t}'],
    )
    const script = await s.execute(`select \${n} as a${dual}; select 1 as b${dual} where \${d1} < \${d2}`, {
      rowLimit: 1,
      params,
    })
    assertEquals(
      script.resultSets.map((r) => String(r.rows[0]?.[0])),
      ['41', '1'],
    )
    const streamed: unknown[][] = []
    await s.stream(`select \${n} as n${dual}`, { columns() {}, rows: async (r) => void streamed.push(...r) }, params)
    assertEquals(
      streamed.map((r) => String(r[0])),
      ['41'],
    )
    const sql = `select \${n} frm x`
    const err = await assertRejects(() => s.execute(sql, { rowLimit: 1, params }), DbError)
    assertEquals(err.position, name === 'mssql' ? 0 : sql.length - 1)
    // In a script, the failing statement's error is located in the script.
    const failing = `select \${n} as a${dual};\nselect \${n} frm x`
    const scriptErr = await assertRejects(() => s.execute(failing, { rowLimit: 1, params }), DbError)
    assertEquals(scriptErr.position, name === 'mssql' ? failing.indexOf('\n') + 1 : failing.length - 1)
  })

  test.skipIf(ignore)(`${name}: transaction state`, async () => {
    const s = await session()
    const begin = c.begin ?? (name === 'mysql' ? 'begin' : 'begin transaction')
    assertEquals(await s.transactionState(), 'idle')
    await s.execute(begin, { rowLimit: 1 })
    assertEquals(await s.transactionState(), 'open')
    await s.execute('commit', { rowLimit: 1 })
    assertEquals(await s.transactionState(), 'idle')
    // Postgres aborts the transaction on any error, DuckDB only on runtime errors (not on binder errors);
    // MySQL, SQL Server and SQLite keep it usable after this error.
    await s.execute(begin, { rowLimit: 1 })
    await assertRejects(() =>
      s.execute(name === 'duckdb' ? `select 'x'::int` : 'select * from does_not_exist', { rowLimit: 1 }),
    )
    assertEquals(await s.transactionState(), name === 'postgres' || name === 'duckdb' ? 'failed' : 'open')
    await s.execute('rollback', { rowLimit: 1 })
    assertEquals(await s.transactionState(), 'idle')
  })

  if (name === 'duckdb') {
    test.skipIf(ignore)(`${name}: macro DDL runs in a schema named after a keyword`, async () => {
      const s = await session()
      await s.execute('create schema "order"; create macro "order".colwerk_kw_so(a) as a + 1', { rowLimit: 1 })
      const ddl = await introspect(s, { kind: 'ddl', schema: 'order', name: 'colwerk_kw_so', object: 'routine' })
      await s.execute(`drop macro "order".colwerk_kw_so; ${ddl}`, { rowLimit: 1 })
      assertEquals(rows(await s.execute('select "order".colwerk_kw_so(1) as v', { rowLimit: 1 })), [[2]])
      await s.execute('drop schema "order" cascade', { rowLimit: 1 })
    })

    test.skipIf(ignore)(`${name}: v1Storage creates the file in the storage format of DuckDB 1.4`, async () => {
      const dir = await tempDir()
      try {
        for (const v1Storage of [true, false]) {
          const s = await (
            await loadDriver(name)
          ).connect({
            ...c.config,
            id: `duck-v1-${v1Storage}`,
            file: join(dir, `${v1Storage}.duckdb`),
            v1Storage,
          })
          try {
            const sql = `select map_extract_value(tags, 'storage_version') from duckdb_databases() where database_name = current_database()`
            assertEquals(rows(await s.execute(sql, { rowLimit: 1 })), [[v1Storage ? 'v1.4.0+' : 'v2.0.0+']])
          } finally {
            await s.close()
          }
        }
      } finally {
        await rm(dir, { recursive: true })
      }
    })

    test.skipIf(ignore)(`${name}: GEOMETRY as WKT`, async () => {
      const res = await (
        await session()
      ).execute(`select 'POLYGON((0 0, 1 0, 1 1, 0 0))'::GEOMETRY as g, 'POINT(1 2)'::GEOMETRY('OGC:CRS84') as crs`, {
        rowLimit: 1,
      })
      assertEquals(
        res.resultSets[0]!.columns.map((c) => c.type),
        ['GEOMETRY', `GEOMETRY('OGC:CRS84')`],
      )
      assertEquals(rows(res), [['POLYGON ((0 0, 1 0, 1 1, 0 0))', 'POINT (1 2)']])
    })

    test.skipIf(ignore)(`${name}: a VARIANT value equals the value it was cast from`, async () => {
      const s = await session()
      const values = [
        'true',
        'false',
        '-5::tinyint',
        '-300::smallint',
        '-70000::integer',
        '-5000000000::bigint',
        '-170141183460469231731687303715884105727::hugeint',
        '200::utinyint',
        '60000::usmallint',
        '4000000000::uinteger',
        '18000000000000000000::ubigint',
        '340282366920938463463374607431768211455::uhugeint',
        '1.5::float',
        '-2.25::double',
        `'nan'::double`,
        '-12.345::decimal(5,3)',
        '123456789.12::decimal(11,2)',
        '-1234567890123456.78::decimal(18,2)',
        '12345678901234567890.123::decimal(38,3)',
        `repeat('ä', 200)`,
        `'\\xDE\\xAD'::blob`,
        `'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'::uuid`,
        `date '2024-01-02'`,
        `date '-0044-03-15'`,
        `time '03:04:05.123456'`,
        `'03:04:05.123456789'::time_ns`,
        `timestamp_s '2024-01-02 03:04:05'`,
        `timestamp_ms '2024-01-02 03:04:05.123'`,
        `timestamp '2024-01-02 03:04:05.123456'`,
        `timestamp_ns '2024-01-02 03:04:05.123456789'`,
        `'03:04:05+02:30'::timetz`,
        `'2024-01-02 03:04:05+00'::timestamptz`,
        `'2024-01-02 03:04:05.123456789+00'::timestamptz_ns`,
        `interval '1 month 2 days 3 seconds'`,
        '12345678901234567890123::bignum',
        `'10110'::bit`,
        `'POINT(1 2)'::geometry`,
        `[1, null, 3]`,
        `{'a': 1, 'b': [{'c': 'x'}], 'd': null}`,
        'null',
      ]
      await s.execute(`set timezone = 'UTC'`, { rowLimit: 1 })
      const res = await s.execute(
        `select ${values.map((v, i) => `${v} as v${i}, (${v})::variant as w${i}`).join(', ')}`,
        { rowLimit: 1 },
      )
      const [row] = rows(res) as unknown[][]
      values.forEach((v, i) => assertEquals(row![2 * i + 1], row![2 * i], v))
    })
  }

  if (name === 'sqlite') {
    test(`${name}: SpatiaLite geometries as WKT`, async () => {
      // POINT(1 2) with SRID 4326 as SpatiaLite stores it: header with SRID and MBR, class type, coordinates, end.
      const point = `x'0001E6100000${'000000000000F03F0000000000000040'.repeat(2)}7C01000000000000000000F03F0000000000000040FE'`
      const res = await (await session()).execute(`select ${point} as g, x'deadbeef' as b`, { rowLimit: 1 })
      assertEquals(rows(res), [['SRID=4326;POINT (1 2)', '0xdeadbeef']])
    })
  }

  if (name === 'mysql') {
    test.skipIf(ignore)(`${name}: geometry as WKT with SRID`, async () => {
      const res = await (
        await session()
      ).execute(`select ST_GeomFromText('POINT(1 2)', 4326) as g, ST_GeomFromText('LINESTRING(0 0, 1 1)') as l`, {
        rowLimit: 1,
      })
      assertEquals(rows(res), [['SRID=4326;POINT (1 2)', 'LINESTRING (0 0, 1 1)']])
    })

    test.skipIf(ignore)(`${name}: string literals survive quotes, backslashes and NO_BACKSLASH_ESCAPES`, async () => {
      const s = await (await loadDriver(name)).connect(c.config)
      try {
        const run = async (sql: string) => rows(await s.execute(sql, { rowLimit: 10 }))
        const lit = sqlDialects.mysql.stringLiteral
        assertEquals(await run(`select instr(@@sql_mode, 'NO_BACKSLASH_ESCAPES') as n`), [[0]])
        await s.execute('create temporary table colwerk_lit_so (v text)', { rowLimit: 1 })
        const values = [`a\\'b\\\\c'\\`, `'); drop table colwerk_lit_so; -- `]
        await s.execute(`insert into colwerk_lit_so values (${lit(values[0]!)})`, { rowLimit: 1 })
        // Generated SQL also runs outside Colwerk's sessions: the literals mean the same in both modes.
        await s.execute(`set session sql_mode = 'NO_BACKSLASH_ESCAPES'`, { rowLimit: 1 })
        for (const v of values) await s.execute(`insert into colwerk_lit_so values (${lit(v)})`, { rowLimit: 1 })
        assertEquals(
          await run('select v from colwerk_lit_so'),
          [values[0], ...values].map((v) => [v]),
        )
      } finally {
        await s.close()
      }
    })

    test.skipIf(ignore)(`${name}: MCP sessions run one statement per call`, async () => {
      assertEquals(
        (await (await session()).execute('select 1 as a; select 2 as b', { rowLimit: 1 })).resultSets.length,
        2,
      )
      const single = await (await loadDriver('mysql')).connect({ ...c.config, singleStatements: true })
      try {
        await assertRejects(() => single.execute('select 1 as a; select 2 as b', { rowLimit: 1 }))
        assertEquals(rows(await single.execute('select 1 as a', { rowLimit: 1 })), [[1]])
      } finally {
        await single.close()
      }
    })

    test.skipIf(ignore)(`${name}: sessions run without NO_BACKSLASH_ESCAPES`, async () => {
      const [[mode]] = rows(await (await session()).execute('select @@session.sql_mode', { rowLimit: 1 })) as [[string]]
      assertEquals(mode.includes('NO_BACKSLASH_ESCAPES'), false)
      assertEquals(rows(await (await session()).execute("select 'a\\';b' as v", { rowLimit: 1 })), [["a';b"]])
    })

    test.skipIf(ignore)(`${name}: scripts with DELIMITER create routines`, async () => {
      const s = await session()
      const res = await s.execute(
        `DELIMITER //
create temporary table if not exists delim_t (x int) //
drop procedure if exists delim_p //
create procedure delim_p() begin insert into delim_t values (1); insert into delim_t values (2); end //
DELIMITER ;
call delim_p(); select count(*) as n from delim_t; drop procedure delim_p;`,
        { rowLimit: 10 },
      )
      assertEquals(rows(res), [['2']])
    })
  }

  if (name === 'postgres') {
    test.skipIf(ignore)(`${name}: sessions take backslashes in strings as they are`, async () => {
      const res = await (await session()).execute('show standard_conforming_strings', { rowLimit: 1 })
      assertEquals(rows(res), [['on']])
    })

    test.skipIf(ignore)(`${name}: a server-side statement_timeout is not reported as cancelled`, async () => {
      const s = await session()
      await s.execute('set statement_timeout = 100', { rowLimit: 1 })
      try {
        const err = await assertRejects(() => s.execute('select pg_sleep(5)', { rowLimit: 1 }), DbError)
        assertEquals(err instanceof AppError, false)
        assertEquals(err.code, '57014')
      } finally {
        await s.execute('reset statement_timeout', { rowLimit: 1 })
      }
    })

    test.skipIf(ignore)(`${name}: cancel without a running statement opens no connection`, async () => {
      const connect = spyOn((await import('pg')).default.Client.prototype, 'connect')
      try {
        await (await session()).cancel()
        assertEquals(connect.mock.calls.length, 0)
      } finally {
        connect.mockRestore()
      }
    })

    // Only when PostGIS is installed in the test database (the postgres image of docker-compose.yml has none).
    const postgis =
      !ignore &&
      rows(await (await session()).execute(`select 1 from pg_extension where extname = 'postgis'`, { rowLimit: 1 }))
        .length > 0
    test.skipIf(!postgis)(`${name}: PostGIS geometry and geography as EWKT`, async () => {
      const s = await session()
      const sql = `select 'SRID=4326;POINT(7.1 50.7)'::geometry as g, 'POINT Z (1 2 3)'::geometry as z,
        'LINESTRING(0 0, 1 1)'::geography as geo, null::geometry as n`
      const expected = [['SRID=4326;POINT (7.1 50.7)', 'POINT Z (1 2 3)', 'SRID=4326;LINESTRING (0 0, 1 1)', null]]
      assertEquals(rows(await s.execute(sql, { rowLimit: 1 })), expected)
      const streamed: unknown[][] = []
      await s.stream(sql, {
        columns: () => {},
        rows: async (r) => {
          streamed.push(...r)
        },
      })
      assertEquals(streamed, expected)
    })

    test.skipIf(ignore)(`${name}: date and timestamp arrays keep the unified string form`, async () => {
      const [[ts, d, tz]] = rows(
        await (
          await session()
        ).execute(
          `select array['2024-01-02 03:04:05.123456'::timestamp, null] as ts, array['2024-01-02'::date] as d,
           array['2024-01-02 03:04:05+00'::timestamptz] as tz`,
          { rowLimit: 1 },
        ),
      ) as [[string[], string[], string[]]]
      assertEquals(ts, ['2024-01-02T03:04:05.123456', null])
      assertEquals(d, ['2024-01-02'])
      assertMatch(tz[0]!, /^2024-01-0[12]T\d{2}:\d{2}:05[+-]\d{2}:\d{2}$/)
    })

    test.skipIf(ignore)(`${name}: generated columns in table DDL`, async () => {
      const s = await session()
      const virtual = rows(
        await s.execute(`select current_setting('server_version_num')::int >= 180000`, { rowLimit: 1 }),
      )[0]![0]
      await s.execute('drop table if exists public.colwerk_gen_so', { rowLimit: 1 })
      await s.execute(
        `create table public.colwerk_gen_so (a int, s int generated always as (a * 2) stored${virtual ? ', v int generated always as (a * 3) virtual' : ''})`,
        { rowLimit: 1 },
      )
      try {
        const ddl = await introspect(s, { kind: 'ddl', schema: 'public', name: 'colwerk_gen_so', object: 'table' })
        assertMatch(ddl, /s integer generated always as \(\(?a \* 2\)?\) stored/)
        if (virtual) assertMatch(ddl, /v integer generated always as \(\(?a \* 3\)?\) virtual/)
      } finally {
        await s.execute('drop table public.colwerk_gen_so', { rowLimit: 1 })
      }
    })

    test.skipIf(ignore)(`${name}: search path`, async () => {
      const s = await (await loadDriver(name)).connect({ ...c.config, searchPath: 'sales, public' })
      try {
        assertEquals(rows(await s.execute('show search_path', { rowLimit: 1 })), [['sales, public']])
      } finally {
        await s.close()
      }
    })
  }

  if (name === 'mssql') {
    test.skipIf(ignore)(`${name}: geometry and geography as WKT`, async () => {
      const sql = `select geometry::STGeomFromText('POLYGON((0 0, 1 0, 1 1, 0 0))', 0) as g,
        geography::Point(50.7, 7.1, 4326) as p,
        geometry::STGeomFromText('GEOMETRYCOLLECTION(POINT(1 2), MULTIPOINT((3 4), EMPTY))', 0) as c,
        geometry::STGeomFromText('POINT(1 2 3 4)', 0) as zm, cast(null as geometry) as n`
      const expected = [
        [
          'POLYGON ((0 0, 1 0, 1 1, 0 0))',
          'SRID=4326;POINT (7.1 50.7)',
          'GEOMETRYCOLLECTION (POINT (1 2), MULTIPOINT ((3 4), EMPTY))',
          'POINT ZM (1 2 3 4)',
          null,
        ],
      ]
      const s = await session()
      assertEquals(rows(await s.execute(sql, { rowLimit: 1 })), expected)
      const streamed: unknown[][] = []
      await s.stream(sql, {
        columns: () => {},
        rows: async (r) => {
          streamed.push(...r)
        },
      })
      assertEquals(streamed, expected)
    })

    test.skipIf(ignore)(`${name}: DECIMAL, NUMERIC and MONEY are exact`, async () => {
      const r = await (
        await session()
      ).execute(
        `select cast('-99999999999999999999999999999999999999' as decimal(38,0)) as d0,
          cast('1234567890123456789012345678.0123456789' as numeric(38,10)) as d10,
          cast('-0.000000000000000000000000000000000001' as decimal(38,36)) as d36,
          cast(0 as decimal(5,2)) as zero,
          cast('922337203685477.5807' as money) as mmax, cast('-922337203685477.5808' as money) as mmin,
          cast('12.5' as money) as m, cast('-214748.3648' as smallmoney) as smin,
          cast(cast('0.1' as decimal(9,3)) as sql_variant) as v`,
        { rowLimit: 1 },
      )
      assertEquals(rows(r), [
        [
          '-99999999999999999999999999999999999999',
          '1234567890123456789012345678.0123456789',
          '-0.000000000000000000000000000000000001',
          '0.00',
          '922337203685477.5807',
          '-922337203685477.5808',
          '12.5000',
          '-214748.3648',
          '0.100',
        ],
      ])
    })

    test.skipIf(ignore)(`${name}: GO separates batches`, async () => {
      const r = await (
        await session()
      ).execute(`declare @x int = 1\nselect @x as a\nGO\nselect 2 as b`, {
        rowLimit: 10,
      })
      assertEquals(
        r.resultSets.map((s) => s.rows),
        [[[1]], [[2]]],
      )
      await assertRejects(
        () => session().then((s) => s.execute(`select 1\nGO\nselect * from does_not_exist`, { rowLimit: 1 })),
        Error,
        'Batch 2:',
      )
    })

    test.skipIf(ignore)(`${name}: session language and date format`, async () => {
      const s = await (
        await loadDriver(name)
      ).connect({
        ...c.config,
        language: 'Deutsch',
        dateFormat: 'ymd',
        connectRetries: 0,
        multiSubnetFailover: true,
      })
      try {
        assertEquals(
          rows(
            await s.execute(
              `select @@language as lang, date_format from sys.dm_exec_sessions where session_id = @@spid`,
              { rowLimit: 1 },
            ),
          ),
          [['Deutsch', 'ymd']],
        )
      } finally {
        await s.close()
      }
    })
  }

  test.skipIf(ignore)(`${name}: stream`, async () => {
    const s = await session()
    let columns: string[] = []
    let count = 0
    let maxBatch = 0
    await s.stream(`select id, total from ${c.schema}.orders`, {
      columns: (cols) => (columns = cols.map((col) => col.name)),
      // A slow consumer: the driver must wait instead of buffering everything.
      rows: async (rows) => {
        count += rows.length
        maxBatch = Math.max(maxBatch, rows.length)
        await new Promise((r) => setTimeout(r, 1))
      },
    })
    assertEquals(columns, ['id', 'total'].map(n))
    assertEquals(count, 50_000)
    assert(maxBatch <= 2048, `batch of ${maxBatch} rows`)

    // A failing sink aborts the statement; the session stays usable.
    let seen = 0
    await assertRejects(
      () =>
        s.stream(`select id from ${c.schema}.orders`, {
          columns: () => {},
          rows: async (rows) => {
            seen += rows.length
            throw new Error('client gone')
          },
        }),
      Error,
      'client gone',
    )
    assert(seen <= 2048, `${seen} rows after abort`)
    assertEquals(String(rows(await s.execute('select 1 as x', { rowLimit: 10 }))[0]), '1')

    // A sink with enough rows stops the stream without an error; the session stays usable.
    let taken = 0
    let calls = 0
    await s.stream(`select id from ${c.schema}.orders`, {
      columns: () => {},
      rows: async (rows) => {
        taken += rows.length
        return ++calls < 2
      },
    })
    assertEquals(calls, 2)
    assert(taken < 50_000, `${taken} rows after stop`)
    assertEquals(String(rows(await s.execute('select 1 as x', { rowLimit: 10 }))[0]), '1')
  })

  test.skipIf(ignore)(`${name}: cancel`, async () => {
    const s = await session()
    const started = performance.now()
    const running = assertRejects(() => s.execute(c.sleep, { rowLimit: 1 }), AppError)
    await new Promise((r) => setTimeout(r, 500))
    await s.cancel()
    assertEquals((await running).key, 'cancelled')
    assert(performance.now() - started < 10_000, 'cancel took too long')
    assertEquals(String(rows(await s.execute('select 1 as x', { rowLimit: 10 }))[0]), '1')
  })

  test.skipIf(ignore)(`${name}: truncate, rename and drop of the schema tree`, async () => {
    const s = await session()
    const d = sqlDialects[sqlDialect(c.config.dialect)]
    const [from, to] = [n('colwerk_ren_so'), n('colwerk_ren2_so')]
    const names = async () => (await introspect(s, { kind: 'tables', schema: c.schema })).map((t) => t.name)
    for (const t of [from, to])
      if ((await names()).includes(t)) await s.execute(`drop table ${c.schema}.${t}`, { rowLimit: 1 })
    await s.execute(`create table ${c.schema}.${from} (x int)`, { rowLimit: 1 })
    await s.execute(`insert into ${c.schema}.${from} values (1)`, { rowLimit: 1 })
    await s.execute(d.rename(c.schema, from, to, 'table'), { rowLimit: 1 })
    const table = `${d.quoteIdent(c.schema)}.${d.quoteIdent(to)}`
    await s.execute(d.truncate(table), { rowLimit: 1 })
    assertEquals(rows(await s.execute(`select count(*) from ${table}`, { rowLimit: 1 }))[0]!.map(Number), [0])
    await s.execute(d.drop(table, 'table'), { rowLimit: 1 })
    const left = await names()
    assert(!left.includes(from) && !left.includes(to), `tables: ${left}`)
  })

  test.skipIf(ignore)(`${name}: introspection`, async () => {
    const s = await session()
    const schemas = (await introspect(s, { kind: 'schemas' })).map((x) => x.name)
    assert(schemas.includes(c.schema), `schemas: ${schemas}`)
    const databases = (await introspect(s, { kind: 'databases' })).map((x) => x.name)
    assert(databases.includes(c.config.database ?? 'memory'), `databases: ${databases}`)
    for (const stmt of c.annotate) await s.execute(stmt, { rowLimit: 1 })
    const tables = await introspect(s, { kind: 'tables', schema: c.schema })
    const orders = tables.find((t) => t.name === n('orders'))!
    assertEquals(orders.kind, 'table')
    assertEquals(orders.comment, name === 'sqlite' ? null : 'Orders')
    assertEquals(orders.partitioning, null)
    // Statistics are approximate: InnoDB samples pages.
    assert(orders.rowEstimate! > 25_000 && orders.rowEstimate! < 100_000, `rowEstimate: ${orders.rowEstimate}`)
    const view = tables.find((t) => t.name === n('order_totals'))!
    assertEquals(view.kind, 'view')
    assertEquals(view.rowEstimate, null)
    assertEquals(view.comment, null)
    const cols = Object.fromEntries(
      (await introspect(s, { kind: 'columns', schema: c.schema, table: n('orders') })).map((col) => [
        col.name.toLowerCase(),
        col,
      ]),
    )
    assertEquals(cols.id!.primaryKey, true)
    assertEquals(cols.id!.nullable, false)
    assertEquals(cols.customer_id!.primaryKey, false)
    assertEquals(cols.customer_id!.references, { schema: c.customersSchema, table: n('customers'), column: n('id') })
    assertEquals(cols.customer_id!.indexes, [n('orders_customer_idx')])
    assertMatch(cols.total!.type, /^(numeric|decimal|number)\(12,\s?2\)$/i)
    assertEquals(cols.total!.comment, name === 'sqlite' ? null : 'Order total')
    assertEquals(cols.id!.comment, null)
  })

  test.skipIf(ignore)(`${name}: foreign keys`, async () => {
    const s = await session()
    const pick = (k: ForeignKeyInfo) => [k.schema, k.table, k.columns, k.refSchema, k.refTable, k.refColumns]
    const expected = [c.schema, n('orders'), [n('customer_id')], c.customersSchema, n('customers'), [n('id')]]
    assertEquals((await introspect(s, { kind: 'foreignKeys', schema: c.schema })).map(pick), [expected])
    assertEquals(
      (await introspect(s, { kind: 'foreignKeys', schema: c.customersSchema, table: n('customers') })).map(pick),
      [expected],
    )
    assertEquals(await introspect(s, { kind: 'foreignKeys', schema: c.schema, table: n('order_totals') }), [])
  })

  test.skipIf(ignore)(`${name}: indexes, routines, DDL`, async () => {
    const s = await session()
    const indexes = await introspect(s, { kind: 'indexes', schema: c.schema, table: n('orders') })
    assertEquals(
      indexes.filter((i) => i.primary).map((i) => [i.columns, i.unique]),
      [[[n('id')], true]],
    )
    assertEquals(
      indexes.find((i) => i.name === n('orders_customer_idx')),
      {
        name: n('orders_customer_idx'),
        columns: [n('customer_id')],
        unique: false,
        primary: false,
      },
    )

    for (const stmt of c.routines) await s.execute(stmt, { rowLimit: 1 })
    if (name === 'sqlite') assertEquals(await introspect(s, { kind: 'routines', schema: c.schema }), [])
    else {
      try {
        const routines = await introspect(s, { kind: 'routines', schema: c.schema })
        assertEquals(
          routines.find((r) => r.name === n('colwerk_add_so')),
          { name: n('colwerk_add_so'), kind: 'function' },
        )
        if (name !== 'duckdb') assertEquals(routines.find((r) => r.name === n('colwerk_touch_so'))?.kind, 'procedure')
        assert(!routines.some((r) => ['sum', 'abs', 'now'].includes(r.name)), 'built-in functions listed')
        assertMatch(
          await introspect(s, { kind: 'ddl', schema: c.schema, name: n('colwerk_add_so'), object: 'routine' }),
          /colwerk_add_so[\s\S]*\+ 1/i,
        )
      } finally {
        for (const stmt of c.dropRoutines) await s.execute(stmt, { rowLimit: 1 })
      }
    }

    const table = await introspect(s, { kind: 'ddl', schema: c.schema, name: n('orders'), object: 'table' })
    assertMatch(table, /^create table/i)
    for (const part of [/customer_id/i, /references/i, /orders_customer_idx/i]) assertMatch(table, part)
    assertMatch(
      await introspect(s, { kind: 'ddl', schema: c.schema, name: n('order_totals'), object: 'view' }),
      /^create\b[\s\S]*view[\s\S]*sum\(/i,
    )
    await assertRejects(() =>
      introspect(s, { kind: 'ddl', schema: c.schema, name: 'does_not_exist_so', object: 'view' }),
    )
  })

  test.skipIf(ignore)(`${name}: the catalog has a method for each of the manifest's schemaObjects`, async () => {
    const { catalog, manifest } = catalogKinds(await session(), name)
    assertEquals(catalog, manifest)
  })

  test.skipIf(ignore)(
    `${name}: schema objects`,
    async () => {
      const s = await session()
      const kinds = engines[name].capabilities.schemaObjects
      const schema = c.schema
      for (const stmt of c.objects ?? []) await s.execute(stmt, { rowLimit: 1 })
      try {
        if (kinds.includes('sequences')) {
          const sequences = await introspect(s, { kind: 'sequences', schema })
          assert(
            sequences.some((x) => x.name === n('colwerk_seq_so')),
            `sequences: ${sequences.map((x) => x.name)}`,
          )
        }
        if (kinds.includes('triggers')) {
          const triggers = await introspect(s, { kind: 'triggers', schema, table: n('colwerk_obj_so') })
          assertEquals(
            triggers.map((x) => [x.name, x.table]),
            [[n('colwerk_trg_so'), n('colwerk_obj_so')]],
          )
          assertMatch(triggers[0]!.event, /^(before|after) insert$/i)
          assertEquals(await introspect(s, { kind: 'triggers', schema, table: n('orders') }), [])
        }
        if (kinds.includes('types')) {
          const type = (await introspect(s, { kind: 'types', schema })).find((x) => x.name === n('colwerk_mood_so'))
          if (type?.labels) assertEquals(type.labels, ['a', 'b'])
          else assertMatch(type?.definition ?? '', /nvarchar\(20\)/)
        }
        if (kinds.includes('checks')) {
          const checks = await introspect(s, { kind: 'checks', schema, table: n('colwerk_obj_so') })
          assertEquals(checks.length, 1)
          assertMatch(checks[0]!.expression, /x\W*\s*>\s*\(?0/i)
          if (name !== 'duckdb') assertEquals(checks[0]!.name, n('colwerk_chk_so'))
        }
        if (c.matview) {
          const tables = await introspect(s, { kind: 'tables', schema })
          assertEquals(tables.find((t) => t.name === n('colwerk_mv_so'))?.kind, 'materialized view')
          assertMatch(
            await introspect(s, { kind: 'ddl', schema, name: n('colwerk_mv_so'), object: 'view' }),
            /^create materialized view[\s\S]*colwerk_obj_so/i,
          )
        }
      } finally {
        for (const stmt of c.dropObjects ?? []) await s.execute(stmt, { rowLimit: 1 })
      }
      // Oracle takes seconds for the DDL of the materialized view.
    },
    30_000,
  )

  test.skipIf(ignore)(`${name}: close`, async () => {
    await shared?.close()
  })
}

test('oracle: Easy Connect refuses parameters in host and service name', async () => {
  const driver = await loadDriver('oracle')
  for (const target of [{ database: 'db?ssl_server_dn_match=false' }, { host: 'db/x' }, { database: 'a b' }]) {
    const err = await assertRejects(() => driver.connect({ ...testConnections.oracle, ...target }), AppError)
    assertEquals(err.key, 'invalidConnectString')
  }
})
