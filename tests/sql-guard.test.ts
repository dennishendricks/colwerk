import { test } from 'bun:test'
import { assertEquals } from './assert.ts'
import { unfilteredWrites, writingStatement } from '../core/sql/guard.ts'
import type { SplitDialect } from '../core/sql/split.ts'

const writes = (sql: string, d: SplitDialect) => writingStatement(sql, d) !== undefined
const kinds = (sql: string, d: SplitDialect) => unfilteredWrites(sql, d).map((r) => r.kind)

test('writingStatement: reads and session statements pass', () => {
  const cases: [string, SplitDialect][] = [
    ['select 1', 'postgres'],
    ['with a as (select 1) select * from a', 'postgres'],
    ['show tables', 'mysql'],
    ['set search_path to x', 'postgres'],
    ['set nocount on', 'mssql'],
    ['declare @x int = 1', 'mssql'],
    ['use db', 'mysql'],
    ['begin', 'postgres'],
    ['commit', 'postgres'],
    ['rollback', 'postgres'],
    ['start transaction read only', 'mysql'],
    ['pragma query_only = on', 'sqlite'],
    ['explain select * from t', 'postgres'],
  ]
  for (const [sql, d] of cases) assertEquals(writes(sql, d), false, `${d}: ${sql}`)
})

test('writingStatement: statements that may write are found', () => {
  const cases: [string, SplitDialect][] = [
    ['update t set a = 1', 'postgres'],
    ['insert into t values (1)', 'postgres'],
    ['create table t (x int)', 'postgres'],
    ['drop table x', 'postgres'],
    ['truncate t', 'postgres'],
    ['explain analyze delete from t', 'postgres'],
    ['select * into x from t', 'mssql'],
    ['with d as (delete from t returning *) select * from d', 'postgres'],
    ['begin update t set a = 1 end', 'mssql'],
    ["copy t to 'x'", 'duckdb'],
    ['call p()', 'mysql'],
    ['exec p', 'mssql'],
    ['DELIMITER //\ncreate procedure p() begin select 1; end//\nDELIMITER ;', 'mysql'],
  ]
  for (const [sql, d] of cases) assertEquals(writes(sql, d), true, `${d}: ${sql}`)
})

test('writingStatement: position of the first writing statement', () => {
  const sql = 'select 1; update t set a = 1'
  assertEquals(writingStatement(sql, 'postgres')?.from, sql.indexOf('update'))
})

test('unfilteredWrites: flags updates and deletes without WHERE and every truncate', () => {
  const cases: [string, SplitDialect, string][] = [
    ['update t set a = 1', 'postgres', 'update'],
    ['delete from t', 'mysql', 'delete'],
    ['delete from t returning *', 'postgres', 'delete'],
    ['update t set a = (select b from u where u.id = 1)', 'postgres', 'update'],
    [`update t set a = 'where'`, 'postgres', 'update'],
    ['delete from t -- where x', 'sqlite', 'delete'],
    ['with x as (select 1) delete from t', 'postgres', 'delete'],
    ['update t set a = u.b from u', 'postgres', 'update'],
  ]
  for (const [sql, d, kind] of cases) assertEquals(kinds(sql, d), [kind as 'update'], `${d}: ${sql}`)
  for (const d of ['postgres', 'mysql', 'mssql', 'duckdb', 'clickhouse'] as const) {
    assertEquals(kinds('truncate table t', d), ['truncate'], d)
    assertEquals(kinds('truncate t', d), ['truncate'], d)
  }
})

test('unfilteredWrites: filtered statements are not flagged', () => {
  const cases: [string, SplitDialect][] = [
    ['update t set a = 1 where id = 1', 'postgres'],
    ['delete from t where id = 1', 'mysql'],
    ['with x as (select 1 where true) update t set a = 1 where id = 1', 'postgres'],
    ['update a join b on a.id = b.id set a.x = 1', 'mysql'],
    ['delete a from a join b on a.id = b.id', 'mysql'],
    ['delete from t using u where t.id = u.id', 'postgres'],
    ['update t set x = 1 from t join u on t.id = u.id', 'mssql'],
    ['alter table t delete where x = 1', 'clickhouse'],
    ['create trigger tr after insert on t begin delete from u; end', 'sqlite'],
    ['create trigger tr after insert on t for each row begin delete from u; end', 'mysql'],
    ['select * from t', 'postgres'],
  ]
  for (const [sql, d] of cases) assertEquals(kinds(sql, d), [], `${d}: ${sql}`)
})

test('unfilteredWrites: a mixed script returns only the offending ranges', () => {
  const sql = 'delete from a where x = 1;\nupdate b set y = 2;\ntruncate c;\nselect 1'
  const found = unfilteredWrites(sql, 'postgres')
  assertEquals(
    found.map((r) => [r.kind, sql.slice(r.from, r.to)]),
    [
      ['update', 'update b set y = 2'],
      ['truncate', 'truncate c'],
    ],
  )
})

test('writingStatement: PL/SQL blocks count as writes', () => {
  for (const sql of [
    'begin purge_orders(2020); end;',
    '/* nightly */ BEGIN\n  purge_orders;\nEND;\n/',
    'begin\nbegin purge_orders; end;\nend;',
    'declare\n  n number := 1;\nbegin\n  purge_orders(n);\nend;',
    '<<outer>> begin purge_orders; end;',
    'begin transaction; end;',
    'select 1 from dual;\nbegin purge_orders; end;',
  ]) {
    assertEquals(writes(sql, 'oracle'), true, sql)
  }
})

test('writingStatement: DENY, SHUTDOWN, RECONFIGURE, ENABLE and DISABLE are writes', () => {
  for (const sql of [
    'set nocount on deny select on t to bob',
    'SET NOCOUNT ON /* x */ DENY SELECT ON t TO bob',
    'set nocount on shutdown with nowait',
    'set nocount on reconfigure with override',
    'set nocount on enable trigger tr on t',
    'set nocount on disable trigger all on database',
    'declare @x int = 1 deny select on t to bob',
    'begin shutdown end',
    'select 1 deny select on t to bob',
    'select 1 enable trigger tr on t',
    'select 1\ndisable trigger tr on t',
  ]) {
    assertEquals(writes(sql, 'mssql'), true, sql)
  }
})

test('writingStatement: plain begin and set statements pass in every dialect', () => {
  const dialects = ['postgres', 'mysql', 'mssql', 'oracle', 'hana', 'clickhouse', 'duckdb', 'sqlite'] as const
  for (const d of dialects) {
    for (const sql of ['begin', 'BEGIN TRANSACTION', 'set search_path to x']) {
      assertEquals(writes(sql, d), false, `${d}: ${sql}`)
    }
  }
  const more: [string, SplitDialect][] = [
    ['set transaction read only', 'oracle'],
    ['begin;\n', 'oracle'],
    ["set enable_seqscan = off; set x = 'disable'", 'postgres'],
    ['select enable, disable from t', 'mssql'],
  ]
  for (const [sql, d] of more) assertEquals(writes(sql, d), false, `${d}: ${sql}`)
})

test('writingStatement: SQL Server statements that write without a common write word', () => {
  for (const sql of [
    "set nocount on writetext t.c @p 'x'",
    "set nocount on updatetext t.c @p 0 null 'x'",
    'set nocount on checkpoint',
    "set nocount on setuser 'bob'",
    'set nocount on revert',
    'set nocount on send on conversation @h message type m',
    "set nocount on send on conversation (@a, @b) ('x')",
    'set nocount on receive top(1) * from q',
    'declare @h int receive message_body from q',
    'set nocount on receive @h = conversation_handle from q',
    'set nocount on receive [message_body] from q',
    'set nocount on receive isnull(message_body, 0x) from q',
    'set nocount on get conversation group @g from q',
    'begin dialog @h from service a to service b',
    'begin conversation timer (@h) timeout = 1',
    'end conversation @h with cleanup',
    'set nocount on move conversation @h to @g',
    'set nocount on add signature to p by certificate c',
    "select 1 writetext t.c @p 'x'",
    'select 1 send on conversation @h message type m',
  ]) {
    assertEquals(writes(sql, 'mssql'), true, sql)
  }
})

test('writingStatement: server-wide and persistent SET and RESET statements', () => {
  const cases: [string, SplitDialect][] = [
    ["set password = 'x'", 'mysql'],
    ["SET PASSWORD FOR 'bob'@'%' = 'x'", 'mysql'],
    ["set @a = 1, password = 'x'", 'mysql'],
    ['set global max_connections = 1', 'mysql'],
    ['set persist max_connections = 1', 'mysql'],
    ['set persist_only max_connections = 1', 'mysql'],
    ['set @@global.max_connections = 1', 'mysql'],
    ['set @@GLOBAL . `max_connections` := 1', 'mysql'],
    ['set @@persist.max_connections = 1', 'mysql'],
    ['set @x = 1, global max_connections = 5', 'mysql'],
    ['set session a = 1, @@global.b = 2', 'mysql'],
    ['set global transaction isolation level read committed', 'mysql'],
    ['set /*!80000 global */ max_connections = 1', 'mysql'],
    ['set statement max_statement_time = 1 for set global max_connections = 1', 'mysql'],
    ['set statement max_statement_time = 1 for flush tables', 'mysql'],
    ['set default role r to bob', 'mysql'],
    ['set default role all', 'clickhouse'],
    ['set resource group g for 12', 'mysql'],
    ['reset persist', 'mysql'],
    ['reset master', 'mysql'],
    ["set system license '…'", 'hana'],
    ['set pse p purpose saml for provider x', 'hana'],
  ]
  for (const [sql, d] of cases) assertEquals(writes(sql, d), true, `${d}: ${sql}`)
})

test('writingStatement: ordinary statements that share words with writing ones pass', () => {
  const cases: [string, SplitDialect][] = [
    ['set @x = 1', 'mysql'],
    ['set @password = 1, @global = 2', 'mysql'],
    ['set @x = @@global.max_connections', 'mysql'],
    ['set names utf8mb4', 'mysql'],
    ['set session sql_mode = @@global.sql_mode', 'mysql'],
    ['set @@session.sql_mode = default', 'mysql'],
    ['set transaction isolation level read committed', 'mysql'],
    ['set role r', 'mysql'],
    ['select id, global, persist from t', 'mysql'],
    ['select send, receive, revert, checkpoint from t', 'postgres'],
    ['select send, receive from t', 'mssql'],
    ['select receive as r, send s from t join conversation on conversation.id = send', 'mssql'],
    ['select case when 1 = 1 then 2 end conversation from t', 'mssql'],
    ['select [revert], [checkpoint], @checkpoint from t', 'mssql'],
    ['set nocount on select send from t', 'mssql'],
    ['select receive from (select 1 as receive) t where receive in (1)', 'mssql'],
    ['reset search_path', 'postgres'],
    ['set role r', 'postgres'],
    ['set default_transaction_read_only = on', 'postgres'],
  ]
  for (const [sql, d] of cases) assertEquals(writes(sql, d), false, `${d}: ${sql}`)
})
