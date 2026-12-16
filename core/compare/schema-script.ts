import { sqlDialects } from '../../engines/index.ts'
import type { SplitDialect } from '../sql/split.ts'
import { schemaHook } from './registry.ts'
import type { Change, SchemaDiff, TableDiff } from './schema-diff.ts'
import type { ObjectDiff, PartDiff, SchemaSnapshot, SnapshotConstraint, SnapshotTable, SnapshotView } from './types.ts'

/** Views before those that depend on them (`dependsOn`); views without dependencies keep their order. */
function dependencyOrder(views: SnapshotView[]): SnapshotView[] {
  const byName = new Map(views.map((v) => [v.name, v]))
  const ordered: SnapshotView[] = []
  const seen = new Set<string>()
  const visit = (v: SnapshotView) => {
    if (seen.has(v.name)) return
    seen.add(v.name)
    for (const d of v.dependsOn ?? []) {
      const dependency = byName.get(d)
      if (dependency) visit(dependency)
    }
    ordered.push(v)
  }
  for (const v of views) visit(v)
  return ordered
}

/**
 * The views to drop and to create: `dropChanged` also drops changed views (PostgreSQL: CREATE OR REPLACE cannot
 * change columns), and with a dropped view every view of the target that depends on it; those are created again from
 * the source.
 */
function viewChanges(dropChanged: boolean, views: Change<SnapshotView>[]) {
  const dropped = new Set(
    views.filter((v) => v.status === 'removed' || (dropChanged && v.status === 'changed')).map((v) => v.name),
  )
  for (let grown = true; grown;) {
    grown = false
    for (const v of views) {
      if (v.target && !dropped.has(v.name) && v.target.dependsOn?.some((d) => dropped.has(d))) {
        dropped.add(v.name)
        grown = true
      }
    }
  }
  const drop = dependencyOrder(views.filter((v) => dropped.has(v.name)).map((v) => v.target!)).reverse()
  const created = views.filter(
    (v) => v.source && (v.status === 'added' || v.status === 'changed' || dropped.has(v.name)),
  )
  const replaced = new Set(created.filter((v) => v.status === 'changed' && !dropped.has(v.name)).map((v) => v.name))
  return { drop, create: dependencyOrder(created.map((v) => v.source!)), replaced }
}

const parts = (part: PartDiff['part'], changes: Change<unknown>[]): PartDiff[] =>
  changes.filter((c) => c.status !== 'same').map((c) => ({ part, name: c.name, status: c.status }))

/** The script that brings the target to the source, and the compared objects with their CREATE text. */
export function deployScript(
  dialect: SplitDialect,
  diff: SchemaDiff,
  source: SchemaSnapshot,
  target: SchemaSnapshot,
): { objects: ObjectDiff[]; script: string } {
  const r = schemaHook(dialect).ddl(target.schema)
  const display = (t?: SnapshotTable) =>
    t ? [r.createTable(t, true), ...t.indexes.map((i) => i.definition)].join(';\n') + ';' : null
  const view = (v?: SnapshotView) => (v ? r.createView(v) : null)

  const objects: ObjectDiff[] = [
    ...diff.tables.map<ObjectDiff>((t) => ({
      kind: 'table',
      name: t.name,
      status: t.status,
      source: display(t.source),
      target: display(t.target),
      parts: [...parts('column', t.columns), ...parts('constraint', t.constraints), ...parts('index', t.indexes)],
    })),
    ...diff.views.map<ObjectDiff>((v) => ({
      kind: 'view',
      name: v.name,
      status: v.status,
      source: view(v.source),
      target: view(v.target),
      parts: [],
    })),
  ]

  const is =
    (...status: string[]) =>
    (c: { status: string }) =>
      status.includes(c.status)
  const existing = diff.tables.filter(
    (t): t is TableDiff & { source: SnapshotTable; target: SnapshotTable } =>
      t.status === 'changed' && !!t.source && !!t.target,
  )
  const added = diff.tables.filter((t) => t.status === 'added')
  const removed = diff.tables.filter((t) => t.status === 'removed')
  const foreign = (c: Change<SnapshotConstraint>) => (c.source ?? c.target)!.type === 'foreign'
  const statements: string[] = []

  // 1. Foreign keys that go away or change, also those of dropped tables.
  for (const t of removed) {
    for (const c of t.target!.constraints.filter((k) => k.type === 'foreign'))
      statements.push(r.dropConstraint(t.name, c))
  }
  for (const t of existing) {
    for (const c of t.constraints.filter((k) => foreign(k) && is('removed', 'changed')(k))) {
      statements.push(r.dropConstraint(t.name, c.target!))
    }
  }
  // 2. Views that go away (see viewChanges), dependents first.
  const views = viewChanges(r.dropsChangedViews, diff.views)
  for (const v of views.drop) statements.push(r.dropView(v.name))
  // 3. Indexes and other constraints that go away or change.
  for (const t of existing) {
    for (const i of t.indexes.filter(is('removed', 'changed'))) statements.push(r.dropIndex(t.name, i.name))
    for (const c of t.constraints.filter((k) => !foreign(k) && is('removed', 'changed')(k))) {
      statements.push(r.dropConstraint(t.name, c.target!))
    }
  }
  // 4. Tables that go away.
  for (const t of removed) statements.push(r.dropTable(t.name))
  // 5. New tables.
  for (const t of added) statements.push(r.createTable(t.source!, false))
  // 6. Columns.
  for (const t of existing) {
    for (const c of t.columns) {
      if (c.status === 'added') statements.push(r.addColumn(t.name, c.source!))
      else if (c.status === 'removed') statements.push(...r.dropColumn(t.name, c.target!))
      else if (c.status === 'changed') statements.push(...r.alterColumn(t.name, c.target!, c.source!))
    }
  }
  // 7. Other constraints and indexes that are new or changed, and the indexes of new tables.
  for (const t of existing) {
    for (const c of t.constraints.filter((k) => !foreign(k) && is('added', 'changed')(k))) {
      statements.push(r.addConstraint(t.name, c.source!))
    }
    for (const i of t.indexes.filter(is('added', 'changed'))) statements.push(i.source!.definition)
  }
  for (const t of added) for (const i of t.source!.indexes) statements.push(i.definition)
  // 8. Foreign keys that are new or changed, and those of new tables.
  for (const t of added) {
    for (const c of t.source!.constraints.filter((k) => k.type === 'foreign'))
      statements.push(r.addConstraint(t.name, c))
  }
  for (const t of existing) {
    for (const c of t.constraints.filter((k) => foreign(k) && is('added', 'changed')(k))) {
      statements.push(r.addConstraint(t.name, c.source!))
    }
  }
  // 9. Views that are new, changed or were dropped with a view they depend on; dependencies first.
  for (const v of views.create) statements.push(r.createView(v, views.replaced.has(v.name)))

  const header = `-- Deploy ${source.schema} → ${target.schema} (Colwerk)`
  if (!statements.length) return { objects, script: `${header}\n-- No differences\n` }
  // In a transaction where DDL rolls back; with GO, every statement is a batch of its own (CREATE VIEW must be).
  const d = sqlDialects[dialect]
  const transaction = d.transactionalDdl ? d.transaction : undefined
  const all = transaction ? [transaction.begin, ...statements, transaction.commit] : statements
  const lines = all.map((s) => (d.split.goBatches ? `${s}\nGO` : `${s};`))
  return { objects, script: `${header}\n${lines.join('\n')}\n` }
}
