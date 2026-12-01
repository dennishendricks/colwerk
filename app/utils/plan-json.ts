// Execution plans of PostgreSQL (EXPLAIN (FORMAT JSON)) and MySQL/MariaDB (EXPLAIN FORMAT=JSON) as operator trees
import type { PlanOperator, PlanStatement } from './showplan.ts'

type Json = Record<string, unknown>

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const sum = (ops: PlanOperator[], key: 'subtreeCost' | 'timeMs') => ops.reduce((s, op) => s + (op[key] ?? 0), 0)

/** Sets the ids (pre-order) and the cost shares once the statement cost is known. */
function finish(root: PlanOperator, statementCost: number) {
  let id = 0
  const walk = (op: PlanOperator) => {
    op.nodeId = id++
    op.costShare = statementCost ? op.cost / statementCost : 0
    op.children.forEach(walk)
  }
  walk(root)
}

function statement(root: PlanOperator, actual: boolean): PlanStatement[] {
  finish(root, root.subtreeCost)
  return [{ text: '', type: '', cost: root.subtreeCost, actual, warnings: [], missingIndexes: [], root }]
}

/**
 * PostgreSQL: rows and times are per loop in EXPLAIN, rows stay so (as in its text plans), times are multiplied by
 * the loops to give the operator's total. Costs are inclusive: an operator's own cost is its total minus its
 * children's.
 */
export function parsePostgresPlan(text: string): PlanStatement[] {
  const parsed: unknown = JSON.parse(text)
  const plan = (Array.isArray(parsed) ? parsed[0] : parsed) as Json | undefined
  if (!isObject(plan?.Plan)) throw new Error('Not a PostgreSQL execution plan')
  const node = (n: Json): PlanOperator => {
    const children = (Array.isArray(n.Plans) ? n.Plans : []).filter(isObject).map(node)
    const subtreeCost = num(n['Total Cost']) ?? 0
    const relation = n['Relation Name'] ?? n['CTE Name'] ?? n['Function Name']
    const alias = n.Alias !== relation ? n.Alias : undefined
    const object = relation && [[n.Schema, relation].filter(Boolean).join('.'), alias].filter(Boolean).join(' ')
    const loops = num(n['Actual Loops'])
    const time = num(n['Actual Total Time'])
    const type = String(n['Node Type'] ?? '')
    return {
      nodeId: 0,
      physicalOp: type,
      logicalOp: String(n['Join Type'] ?? n.Strategy ?? type),
      object: object ? `${object}${n['Index Name'] ? ` (${String(n['Index Name'])})` : ''}` : undefined,
      estimatedRows: num(n['Plan Rows']) ?? 0,
      actualRows: num(n['Actual Rows']),
      actualExecutions: loops,
      subtreeCost,
      cost: Math.max(0, subtreeCost - sum(children, 'subtreeCost')),
      costShare: 0,
      timeMs: time === undefined ? undefined : time * (loops ?? 1),
      warnings: [],
      children,
    }
  }
  const root = node(plan.Plan)
  return statement(root, root.actualRows !== undefined)
}

// MySQL's and MariaDB's names of the table access types, as in MySQL Workbench's visual explain.
const ACCESS: Record<string, string> = {
  ALL: 'Full Table Scan',
  index: 'Full Index Scan',
  range: 'Index Range Scan',
  ref: 'Non-Unique Key Lookup',
  eq_ref: 'Unique Key Lookup',
  const: 'Single Row Lookup',
  system: 'Single Row Lookup',
  fulltext: 'Fulltext Index Search',
  ref_or_null: 'Key Lookup With NULL',
  index_merge: 'Index Merge',
  unique_subquery: 'Unique Subquery',
  index_subquery: 'Index Subquery',
  hash: 'Hash Join',
}
// Objects that describe an operator instead of being one.
const DETAILS = new Set(['cost_info', 'query_optimization', 'r_engine_stats', 'expression_cache'])

/**
 * MySQL and MariaDB: nested objects (query_block, nested_loop, filesort, …) with the tables as leaves. Only tables
 * (and MySQL's sorts) have costs of their own; MariaDB's runtime fields (`r_…`) come with ANALYZE FORMAT=JSON.
 */
export function parseMysqlPlan(text: string): PlanStatement[] {
  const parsed: unknown = JSON.parse(text)
  if (!isObject(parsed) || !isObject(parsed.query_block)) throw new Error('Not a MySQL execution plan')
  let actual = false

  const label = (key: string) => key.replace(/[_-]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
  const members = (key: string, value: unknown): PlanOperator[] => {
    if (DETAILS.has(key)) return []
    if (isObject(value)) return [node(key, value)]
    if (!Array.isArray(value) || !value.some(isObject)) return []
    // nested_loop and the like: an operator whose items are objects with the operator as their only key.
    const items = value.filter(isObject).flatMap((item) => {
      const keys = Object.keys(item)
      return keys.length === 1 ? members(keys[0]!, item[keys[0]!]) : [node(key, item)]
    })
    return [{ ...operator(label(key)), children: items, subtreeCost: sum(items, 'subtreeCost') }]
  }

  function operator(name: string): PlanOperator {
    return {
      nodeId: 0,
      physicalOp: name,
      logicalOp: name,
      estimatedRows: 0,
      subtreeCost: 0,
      cost: 0,
      costShare: 0,
      warnings: [],
      children: [],
    }
  }

  function node(key: string, n: Json): PlanOperator {
    const children = Object.entries(n).flatMap(([k, v]) => members(k, v))
    const costInfo = isObject(n.cost_info) ? n.cost_info : {}
    const cost = (s: unknown) => (typeof s === 'string' ? Number(s) || 0 : (num(s) ?? 0))
    const table = key === 'table'
    // MySQL: read and evaluation cost (as strings); MariaDB: `cost`. Sorts have a cost of their own in MySQL.
    const own = table ? (num(n.cost) ?? cost(costInfo.read_cost) + cost(costInfo.eval_cost)) : cost(costInfo.sort_cost)
    const rRows = num(n.r_rows)
    const rLoops = num(n.r_loops)
    if (rLoops !== undefined) actual = true
    const time =
      num(n.r_total_time_ms) ??
      (n.r_table_time_ms !== undefined ? (num(n.r_table_time_ms) ?? 0) + (num(n.r_other_time_ms) ?? 0) : undefined)
    const access = String(n.access_type ?? '')
    const index = n.key
    const op = operator(table ? (ACCESS[access] ?? access) || 'Table' : label(key))
    return {
      ...op,
      logicalOp: table && access ? access : op.logicalOp,
      object: table && n.table_name ? `${String(n.table_name)}${index ? ` (${String(index)})` : ''}` : undefined,
      estimatedRows: num(n.rows_examined_per_scan) ?? num(n.rows) ?? 0,
      actualRows: table ? (rRows ?? (rLoops !== undefined ? 0 : undefined)) : undefined,
      actualExecutions: table ? rLoops : undefined,
      subtreeCost: own + sum(children, 'subtreeCost'),
      cost: own,
      timeMs: time,
      children,
    }
  }

  const root = node('query_block', parsed.query_block)
  return statement(root, actual)
}
