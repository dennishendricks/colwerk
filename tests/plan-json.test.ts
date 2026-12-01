// Plans of PostgreSQL and MySQL/MariaDB as operator trees; fixtures from PostgreSQL 17 and MariaDB 11.8 (the test
// databases), the MySQL plan written by hand in MySQL 8's format.
import { test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { assert, assertEquals } from './assert.ts'
import { parseMysqlPlan, parsePostgresPlan } from '../app/utils/plan-json.ts'
import type { PlanOperator } from '../app/utils/showplan.ts'

const fixture = (name: string) => readFileSync(new URL(`./fixtures/plans/${name}`, import.meta.url), 'utf8')

/** Depth, operator, object, estimated and actual rows of each operator in tree order. */
function flat(op: PlanOperator, depth = 0): unknown[][] {
  return [
    [depth, op.physicalOp, op.object, op.estimatedRows, op.actualRows],
    ...op.children.flatMap((c) => flat(c, depth + 1)),
  ]
}
const all = (op: PlanOperator): PlanOperator[] => [op, ...op.children.flatMap(all)]
const close = (a: number, b: number) => Math.abs(a - b) < 1e-9

test('plan-json: PostgreSQL estimated plan', () => {
  const [s, ...rest] = parsePostgresPlan(fixture('postgres.json'))
  assertEquals(rest, [])
  assertEquals([s!.actual, s!.cost], [false, 22.75])
  assertEquals(flat(s!.root!), [
    [0, 'Limit', undefined, 5, undefined],
    [1, 'Sort', undefined, 5, undefined],
    [2, 'Aggregate', undefined, 5, undefined],
    [3, 'Sort', undefined, 5, undefined],
    [4, 'Hash Join', undefined, 5, undefined],
    [5, 'Seq Scan', 'pg_class c', 428, undefined],
    [5, 'Hash', undefined, 1, undefined],
    [6, 'Seq Scan', 'pg_namespace n', 1, undefined],
  ])
  const ops = all(s!.root!)
  assertEquals(ops[4]!.logicalOp, 'Inner')
  assertEquals(
    ops.map((op) => op.nodeId),
    [0, 1, 2, 3, 4, 5, 6, 7],
  )
  // Own costs add up to the statement cost; the scan of pg_class is the most expensive.
  assert(
    close(
      ops.reduce((sum, op) => sum + op.cost, 0),
      22.75,
    ),
  )
  assert(close(ops[5]!.costShare, 18.28 / 22.75))
  assert(ops.every((op) => op.timeMs === undefined))
})

test('plan-json: PostgreSQL actual plan has rows and times', () => {
  const [s] = parsePostgresPlan(fixture('postgres-analyze.json'))
  assert(s!.actual)
  const ops = all(s!.root!)
  assertEquals(ops[5]!.actualRows, 428)
  assert(ops.every((op) => op.timeMs !== undefined))
  assert(ops[0]!.timeMs! >= ops[5]!.timeMs!)
})

test('plan-json: MariaDB plans', () => {
  const [s] = parseMysqlPlan(fixture('mariadb.json'))
  assertEquals(s!.actual, false)
  assertEquals(flat(s!.root!), [
    [0, 'Query Block', undefined, 0, undefined],
    [1, 'Filesort', undefined, 0, undefined],
    [2, 'Temporary Table', undefined, 0, undefined],
    [3, 'Nested Loop', undefined, 0, undefined],
    [4, 'Full Table Scan', 'pa', 500, undefined],
    [4, 'Non-Unique Key Lookup', 'pb (a_id)', 3, undefined],
  ])
  assert(close(s!.cost, 0.0923548 + 0.6350259))
  const [a] = parseMysqlPlan(fixture('mariadb-analyze.json'))
  assert(a!.actual)
  const tables = all(a!.root!).filter((op) => op.object)
  assert(tables.every((op) => op.actualRows !== undefined && op.timeMs !== undefined))
  assert(a!.root!.timeMs! > 0)
})

test('plan-json: MySQL costs come from cost_info', () => {
  const [s] = parseMysqlPlan(fixture('mysql.json'))
  assertEquals(flat(s!.root!), [
    [0, 'Query Block', undefined, 0, undefined],
    [1, 'Ordering Operation', undefined, 0, undefined],
    [2, 'Nested Loop', undefined, 0, undefined],
    [3, 'Full Table Scan', 'a', 4, undefined],
    [3, 'Unique Key Lookup', 'b (PRIMARY)', 1, undefined],
  ])
  const ops = all(s!.root!)
  assert(close(s!.cost, 1.1))
  assertEquals(
    ops.map((op) => Math.round(op.cost * 100)),
    [0, 40, 0, 65, 5],
  )
})

test('plan-json: other documents are refused', () => {
  for (const [parse, text] of [
    [parsePostgresPlan, '{"query_block": {}}'],
    [parseMysqlPlan, '[{"Plan": {}}]'],
    [parseMysqlPlan, 'not json'],
  ] as const) {
    let failed = false
    try {
      parse(text)
    } catch {
      failed = true
    }
    assert(failed)
  }
})
