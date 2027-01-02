import { test } from 'bun:test'
import { assertEquals } from './assert.ts'
import { formatScript, formatSql } from '../app/utils/sql-format.ts'
import { defaultSqlFormatOptions } from '../core/data/settings.ts'
import { editorDialects } from '../engines/editor.ts'
import type { SplitDialect } from '../engines/index.ts'

test('formats with leading commas, indented joins and on on its own line', () => {
  const sql = `select a.id, b.name as n, count(*) -- cnt
from sales.orders a inner join sales.customers b on a.customer_id = b.id and b.x <> 1 left join foo f on f.id=a.id
where a.x <> 2 and b.y in (1,2,3) group by a.id, b.name`
  assertEquals(
    formatSql(sql, 'postgres'),
    `select
    a.id
    ,b.name as n
    ,count(*) -- cnt
from
    sales.orders a
    inner join sales.customers b
        on a.customer_id = b.id
        and b.x != 1
    left join foo f
        on f.id = a.id
where
    a.x != 2
    and b.y in (1, 2, 3)
group by
    a.id
    ,b.name`,
  )
})

test('joined subqueries, nested joins and multi-line conditions', () => {
  const sql = `select * from t join (select u.id from u join v on v.id = u.id) s on s.id = t.id and (s.a = 1 or s.b = 2) cross join w`
  assertEquals(
    formatSql(sql, 'postgres'),
    `select
    *
from
    t
    join (
        select
            u.id
        from
            u
            join v
                on v.id = u.id
    ) s
        on s.id = t.id
        and (
            s.a = 1
            or s.b = 2
        )
    cross join w`,
  )
})

test('leaves strings and comments alone and drops a trailing select comma', () => {
  assertEquals(
    formatSql(`select 'a <> b, c' as x, y, -- p, q\nz, from t`, 'postgres'),
    `select
    'a <> b, c' as x
    ,y -- p, q
    ,z
from
    t`,
  )
  assertEquals(
    formatSql('select [a<>b], "c<>d" from t', 'mssql'),
    `select
    [a<>b]
    ,"c<>d"
from
    t`,
  )
})

test('ctes start on the with line, separated by blank lines', () => {
  const sql = `with recursive a as (select id from t where x = 1), b as (with c as (select 1 as id) select id from c) select a.id from a join b on a.id = b.id`
  assertEquals(
    formatSql(sql, 'postgres'),
    `with recursive a as (
    select
        id
    from
        t
    where
        x = 1
)

,b as (
    with c as (
        select
            1 as id
    )

    select
        id
    from
        c
)

select
    a.id
from
    a
    join b
        on a.id = b.id`,
  )
})

test('blank lines around set operators', () => {
  const sql = `select a from t union all select b from u where b in (select c from v except select d from w)`
  assertEquals(
    formatSql(sql, 'postgres'),
    `select
    a
from
    t

union all

select
    b
from
    u
where
    b in (
        select
            c
        from
            v

        except

        select
            d
        from
            w
    )`,
  )
})

test('options: trailing commas, operators at the line end, <> kept', () => {
  const sql = `select a, b, from t join u on u.id = t.id and u.x <> 1 where t.a = 1 and t.b = 2`
  assertEquals(
    formatSql(sql, 'postgres', {
      ...defaultSqlFormatOptions,
      commas: 'trailing',
      logicalOperatorNewline: 'after',
      bangNotEqual: false,
    }),
    `select
    a,
    b
from
    t
    join u
        on u.id = t.id and
        u.x <> 1
where
    t.a = 1 and
    t.b = 2`,
  )
})

test('options: tabs, two spaces, letter case and expression width', () => {
  const sql = `with c as (select 1) select a, count(*), cast(b as varchar) from c join d on d.id = c.id and d.x in (1, 2, 3)`
  assertEquals(
    formatSql(sql, 'postgres', {
      ...defaultSqlFormatOptions,
      indent: 'tab',
      keywordCase: 'upper',
      functionCase: 'lower',
      dataTypeCase: 'upper',
      identifierCase: 'upper',
    }),
    `WITH C AS (
\tSELECT
\t\t1
)

SELECT
\tA
\t,count(*)
\t,cast(B AS VARCHAR)
FROM
\tC
\tJOIN D
\t\tON D.ID = C.ID
\t\tAND D.X IN (1, 2, 3)`,
  )
  assertEquals(
    formatSql('select a from t join u on u.id = t.id where t.x in (1, 2, 3)', 'postgres', {
      ...defaultSqlFormatOptions,
      indent: 'spaces2',
      expressionWidth: 20,
    }),
    `select
  a
from
  t
  join u
    on u.id = t.id
where
  t.x in (1, 2, 3)`,
  )
})

const dialects = Object.keys(editorDialects) as SplitDialect[]

test('keeps variables in every dialect, also next to names, in strings and in comments', () => {
  const sql = `select a from sales_\${year}_x where a = \${von} and b = '\${tag}' -- \${note}\nand c = /* \${c} */ \${Bis}`
  for (const dialect of dialects) {
    assertEquals(
      formatSql(sql, dialect, { ...defaultSqlFormatOptions, identifierCase: 'upper' }),
      `select
    A
from
    sales_\${year}_x
where
    A = \${von}
    and B = '\${tag}' -- \${note}
    and C = /* \${c} */ \${Bis}`,
      dialect,
    )
  }
})

const unchanged = (sql: string, dialect: SplitDialect, skipped = 1) =>
  assertEquals(formatScript(sql, dialect), { sql, skipped }, dialect)

test('keeps DELIMITER, GO and / lines', () => {
  assertEquals(formatScript('DELIMITER //\nselect 1 //\nDELIMITER ;\nselect 2;', 'mysql'), {
    sql: 'DELIMITER //\nselect\n    1 //\nDELIMITER ;\nselect\n    2;',
    skipped: 0,
  })
  assertEquals(formatSql('select 1 -- a\nGO\nselect 2', 'mssql'), 'select\n    1 -- a\nGO\nselect\n    2')
  assertEquals(formatSql('select 1 from dual\n/\n', 'oracle'), 'select\n    1\nfrom\n    dual\n/')
})

test('separates statements by a blank line and keeps ; out of comments', () => {
  assertEquals(
    formatSql('\nselect 1; select 2 -- two\n;\n\n\n-- three\nselect 3;\n', 'postgres'),
    'select\n    1;\n\nselect\n    2 -- two\n;\n\n-- three\nselect\n    3;',
  )
})

test('leaves routines and triggers unchanged', () => {
  unchanged('CREATE PROCEDURE p AS\nBEGIN\n  select 1;\n  select 2;\nEND', 'mssql')
  unchanged('CREATE PROCEDURE p(IN a INT)\nBEGIN\n  select a;\nEND', 'mysql')
  unchanged('CREATE PROCEDURE p(a int) AS\nBEGIN\n  x := :a;\nEND', 'hana')
  unchanged('BEGIN\n  for r in (select 1 from dual) loop\n    null;\n  end loop;\nEND;', 'oracle')
  unchanged('create trigger t after insert on a begin delete from b; end', 'sqlite')
  unchanged('create function f() returns int language sql as $$ select 1 $$', 'postgres')
  assertEquals(
    formatScript('DELIMITER //\nCREATE TRIGGER t BEFORE INSERT ON a FOR EACH ROW BEGIN SET @x = 1; END//', 'mysql'),
    { sql: 'DELIMITER //\nCREATE TRIGGER t BEFORE INSERT ON a FOR EACH ROW BEGIN SET @x = 1; END//', skipped: 1 },
  )
  assertEquals(formatSql('create view v as select a from t', 'mssql'), 'create view v as\nselect\n    a\nfrom\n    t')
})

test('leaves procedural blocks unchanged, also where they are split at ;', () => {
  unchanged('if @x = 1\nbegin\n  update t set a = 1;\n  delete from u;\nend', 'mssql')
  unchanged('begin try\n  select 1/0;\nend try\nbegin catch\n  select case when 1 = 1 then 2 end;\nend catch', 'mssql')
  unchanged('do $$ begin raise notice 1; end $$', 'postgres')
  assertEquals(formatScript('if 1 = 1 begin\n  select 1;\n  select 2;\nend\nGO\nselect 3', 'mssql'), {
    sql: 'if 1 = 1 begin\n  select 1;\n  select 2;\nend\nGO\nselect\n    3',
    skipped: 1,
  })
  // Transactions and columns named begin or end are ordinary statements.
  assertEquals(formatScript('begin; select begin, end from t; commit;', 'postgres').skipped, 0)
})

test('formats the other statements if one cannot be parsed', () => {
  assertEquals(formatScript('select 1;\n  select );\nselect 2', 'postgres'), {
    sql: 'select\n    1;\n  select );\nselect\n    2',
    skipped: 1,
  })
})

// The examples of the formatter's issue and more, each run through every dialect.
const examples = [
  'select a from t where a = ${von} and b <> 2',
  'DELIMITER //\nCREATE PROCEDURE p()\nBEGIN\n  select 1;\nEND //\nDELIMITER ;\nselect 2;',
  'CREATE PROCEDURE p(a int) AS\nBEGIN\n  x := :a;\nEND;',
  'CREATE PROCEDURE p AS BEGIN select 1; update t set a = 2; END\nGO\nselect 3',
  'begin\n  for i in 1..10 loop\n    null;\n  end loop;\nend;\n/',
  'merge into t using s on t.id = s.id when matched then update set t.a = s.a, t.b = 2 when not matched then insert (id) values (s.id);',
  "select 'a <> b,\n  c' as x, y, /* d,\n   e */ z, from t; -- trailing\nselect case when a then 1 end from t union select 2",
  'with c as (select 1 as id) select * from c join d on d.id = c.id and d.x in (1, 2)',
  'select );\nselect 1',
  'select x, -- one\n  y\n  -- two\n  ,z, /* three */ w from t',
  "merge into t using s on t.id = s.id -- c\nwhen matched /* d\n  e */ and s.x = 'a\n b' then -- f\nupdate set a = 'x\n  y', b = 1 /* g\n   * h\n */\n-- i\nwhen not matched then insert (a) values (1) returning *;",
  'with x as (select 1) merge into t using x on a = b when not matched by target then insert values (1) output inserted.*;',
]

// What formatting may change: whitespace, letter case, comma position and `<>` to `!=`.
const essence = (sql: string) =>
  sql
    .replace(/!=/g, '<>')
    .replace(/[\s,]+/g, '')
    .toLowerCase()

test('changes only whitespace, case, commas and <>, and formatting twice changes nothing more', () => {
  for (const commas of ['leading', 'trailing'] as const) {
    const options = { ...defaultSqlFormatOptions, keywordCase: 'upper' as const, commas }
    for (const dialect of dialects) {
      for (const sql of examples) {
        const once = formatSql(sql, dialect, options)
        assertEquals(essence(once), essence(sql), dialect)
        assertEquals(formatSql(once, dialect, options), once, dialect)
      }
    }
  }
})

const merge =
  'merge into t using s on t.id = s.id when matched and s.d = 1 then delete when matched then update set t.a = s.a, t.b = 2 when not matched then insert (id, a) values (s.id, s.a);'

test('puts each WHEN … THEN of a MERGE on its own line with its action indented', () => {
  assertEquals(
    formatSql(merge, 'postgres'),
    `merge into t using s on t.id = s.id
when matched and s.d = 1 then
    delete
when matched then
    update set
        t.a = s.a
        ,t.b = 2
when not matched then
    insert (id, a)
    values
        (s.id, s.a);`,
  )
  for (const dialect of dialects) {
    const lines = formatSql(merge, dialect).split('\n')
    assertEquals(
      lines.filter((l) => l.startsWith('when')),
      ['when matched and s.d = 1 then', 'when matched then', 'when not matched then'],
      dialect,
    )
    assertEquals(
      lines.slice(lines.indexOf('when matched then') + 1, lines.indexOf('when not matched then')),
      ['    update set', '        t.a = s.a', '        ,t.b = 2'],
      dialect,
    )
  }
})

test('MERGE: CASE stays in its branch, OUTPUT follows the branches, strings and comments keep their text', () => {
  assertEquals(
    formatSql(
      "merge into t using s on t.id = s.id when matched then -- changed\nupdate set a = case when s.x then 'y\n  z' end when not matched by source then delete output $action;",
      'mssql',
    ),
    `merge into
    t using s on t.id = s.id
when matched then
    -- changed
    update set
        a = case
            when s.x then 'y
  z'
        end
when not matched by source then
    delete
output $action;`,
  )
})
