// Server only: SQL Server's data and schema compare: catalog snapshot, computed and identity columns, key order and
// the DDL of the deploy script
import { type CompareHook, Ddl, generatedChanged } from '../../core/compare/hook.ts'
import { append, buildTables, group, groupByTable, type Snapshot, toViews } from '../../core/compare/snapshot.ts'
import { flag, normalize, query } from '../../core/compare/sql.ts'
import type { SnapshotColumn, SnapshotConstraint, SnapshotIndex, SnapshotView } from '../../core/compare/types.ts'
import type { Session } from '../../core/types/index.ts'
import { mssqlSql } from './dialect.ts'

const q = (name: string) => mssqlSql.quoteIdent(name)
const direction = (descending: unknown) => (flag(descending) ? 'DESC' : 'ASC')

async function snapshot(session: Session, schema: string): Promise<Snapshot> {
  // The driver (and with it tedious) is only loaded when it is needed.
  const { COLUMN_TYPE } = await import('./driver.ts')
  const S = mssqlSql.stringLiteral(schema)
  const skipped: string[] = []
  const tables = await query<{ name: string }>(
    session,
    `select name from sys.tables where schema_id = schema_id(${S}) and is_ms_shipped = 0 order by 1`,
  )
  const columns = await query<{
    table_name: string
    name: string
    type: string
    nullable: unknown
    default: string | null
    default_name: string | null
    identity: string | null
    generated: string | null
    stored: unknown
  }>(
    session,
    `select t.name as table_name, c.name, ${COLUMN_TYPE} as type, c.is_nullable as nullable, d.definition as [default], d.name as default_name,
       case when ic.object_id is not null then cast(ic.seed_value as varchar(40)) + ',' + cast(ic.increment_value as varchar(40)) end as [identity],
       cc.definition as generated, cc.is_persisted as stored
     from sys.columns c join sys.tables t on t.object_id = c.object_id
     left join sys.default_constraints d on d.object_id = c.default_object_id
     left join sys.identity_columns ic on ic.object_id = c.object_id and ic.column_id = c.column_id
     left join sys.computed_columns cc on cc.object_id = c.object_id and cc.column_id = c.column_id
     where t.schema_id = schema_id(${S}) and t.is_ms_shipped = 0 order by t.name, c.column_id`,
  )
  const keys = await query<{
    table_name: string
    name: string
    type: string
    index_type: string
    column_name: string
    is_desc: unknown
  }>(
    session,
    `select t.name as table_name, k.name, k.type, i.type_desc as index_type, c.name as column_name, ic.is_descending_key as is_desc
     from sys.key_constraints k join sys.tables t on t.object_id = k.parent_object_id
     join sys.indexes i on i.object_id = k.parent_object_id and i.index_id = k.unique_index_id
     join sys.index_columns ic on ic.object_id = i.object_id and ic.index_id = i.index_id and ic.key_ordinal > 0
     join sys.columns c on c.object_id = ic.object_id and c.column_id = ic.column_id
     where t.schema_id = schema_id(${S}) and t.is_ms_shipped = 0 order by t.name, k.name, ic.key_ordinal`,
  )
  const checks = await query<{ table_name: string; name: string; definition: string }>(
    session,
    `select t.name as table_name, k.name, k.definition from sys.check_constraints k join sys.tables t on t.object_id = k.parent_object_id
     where t.schema_id = schema_id(${S}) and t.is_ms_shipped = 0`,
  )
  const foreignKeys = await query<{
    table_name: string
    name: string
    column_name: string
    ref_schema: string
    ref_table: string
    ref_column: string
    delete_rule: string
    update_rule: string
  }>(
    session,
    `select t.name as table_name, f.name, c.name as column_name, rs.name as ref_schema, rt.name as ref_table, rc.name as ref_column,
       f.delete_referential_action_desc as delete_rule, f.update_referential_action_desc as update_rule
     from sys.foreign_keys f join sys.tables t on t.object_id = f.parent_object_id
     join sys.foreign_key_columns fc on fc.constraint_object_id = f.object_id
     join sys.columns c on c.object_id = fc.parent_object_id and c.column_id = fc.parent_column_id
     join sys.tables rt on rt.object_id = fc.referenced_object_id join sys.schemas rs on rs.schema_id = rt.schema_id
     join sys.columns rc on rc.object_id = fc.referenced_object_id and rc.column_id = fc.referenced_column_id
     where t.schema_id = schema_id(${S}) and t.is_ms_shipped = 0 order by t.name, f.name, fc.constraint_column_id`,
  )
  const indexRows = await query<{
    table_name: string
    name: string
    is_unique: unknown
    type: number
    type_desc: string
    filter: string | null
    column_name: string
    is_desc: unknown
    included: unknown
  }>(
    session,
    `select t.name as table_name, i.name, i.is_unique, i.type, i.type_desc, i.filter_definition as filter, c.name as column_name,
       ic.is_descending_key as is_desc, ic.is_included_column as included
     from sys.indexes i join sys.tables t on t.object_id = i.object_id
     join sys.index_columns ic on ic.object_id = i.object_id and ic.index_id = i.index_id
     join sys.columns c on c.object_id = ic.object_id and c.column_id = ic.column_id
     where t.schema_id = schema_id(${S}) and t.is_ms_shipped = 0 and i.is_primary_key = 0 and i.is_unique_constraint = 0
       and i.is_hypothetical = 0 and i.index_id > 0
     order by t.name, i.name, ic.is_included_column, ic.key_ordinal, ic.index_column_id`,
  )
  const views = await query<{ name: string; definition: string }>(
    session,
    `select o.name, object_definition(o.object_id) as definition from sys.views o where o.schema_id = schema_id(${S}) and o.is_ms_shipped = 0`,
  )

  const constraints = new Map<string, SnapshotConstraint[]>()
  for (const rows of group(keys, (k) => JSON.stringify([k.table_name, k.name])).values()) {
    const first = rows[0]!
    const primary = first.type === 'PK'
    append(constraints, first.table_name, {
      name: first.name,
      type: primary ? 'primary' : 'unique',
      definition: `${primary ? 'PRIMARY KEY' : 'UNIQUE'} ${first.index_type} (${rows.map((r) => `${q(r.column_name)} ${direction(r.is_desc)}`).join(', ')})`,
      columns: rows.map((r) => r.column_name),
    })
  }
  for (const c of checks) {
    append(constraints, c.table_name, { name: c.name, type: 'check', definition: `CHECK ${c.definition}`, columns: [] })
  }
  for (const rows of group(foreignKeys, (f) => JSON.stringify([f.table_name, f.name])).values()) {
    const first = rows[0]!
    const rule = (action: string) => action.replaceAll('_', ' ')
    append(constraints, first.table_name, {
      name: first.name,
      type: 'foreign',
      definition: `FOREIGN KEY (${rows.map((r) => q(r.column_name)).join(', ')}) REFERENCES ${q(first.ref_schema)}.${q(first.ref_table)} (${rows.map((r) => q(r.ref_column)).join(', ')}) ON DELETE ${rule(first.delete_rule)} ON UPDATE ${rule(first.update_rule)}`,
      columns: rows.map((r) => r.column_name),
    })
  }
  const indexes = new Map<string, SnapshotIndex[]>()
  for (const rows of group(indexRows, (i) => JSON.stringify([i.table_name, i.name])).values()) {
    const first = rows[0]!
    // Only clustered and nonclustered rowstore indexes are compared (not columnstore, XML or spatial).
    if (first.type !== 1 && first.type !== 2) {
      skipped.push(`${first.table_name}.${first.name}`)
      continue
    }
    const key = rows
      .filter((r) => !flag(r.included))
      .map((r) => `${q(r.column_name)} ${direction(r.is_desc).toLowerCase()}`)
    const included = rows.filter((r) => flag(r.included)).map((r) => q(r.column_name))
    append(indexes, first.table_name, {
      name: first.name,
      definition:
        `create ${flag(first.is_unique) ? 'unique ' : ''}${first.type === 1 ? 'clustered' : 'nonclustered'} index ${q(first.name)} on ${q(schema)}.${q(first.table_name)} (${key.join(', ')})` +
        `${included.length ? ` include (${included.join(', ')})` : ''}${first.filter ? ` where ${first.filter}` : ''}`,
    })
  }
  return {
    tables: buildTables(
      tables.map((t) => t.name),
      groupByTable(columns, (c) => ({
        name: c.name,
        type: c.type,
        nullable: flag(c.nullable),
        default: c.default,
        defaultName: c.default_name ?? undefined,
        identity: c.identity,
        generated: c.generated === null ? null : { expression: c.generated, stored: flag(c.stored) },
      })),
      constraints,
      indexes,
    ),
    views: toViews(views),
    skipped,
  }
}

/** `create view <name>` of a view definition (also `create or alter`), with the possibly qualified name. */
const VIEW_HEAD = /^\s*create\s+(?:or\s+alter\s+)?view\s+(?:(?:\[[^\]]+\]|\w+)\s*\.\s*)?(?:\[[^\]]+\]|\w+)/i

class MssqlDdl extends Ddl {
  // The default is its own constraint, added with the column.
  columnDef(table: string, c: SnapshotColumn): string {
    const name = this.q(c.name)
    if (c.generated) return `${name} as ${c.generated.expression}${c.generated.stored ? ' persisted' : ''}`
    const parts = [name, c.type]
    if (c.identity) parts.push(`identity(${c.identity})`)
    parts.push(c.nullable ? 'null' : 'not null')
    if (c.default !== null) parts.push(`constraint ${this.defaultName(table, c.name)} default ${c.default}`)
    return parts.join(' ')
  }

  /** The default constraints this script creates are named after table and column. */
  defaultName = (table: string, column: string) => this.q(`DF_${table}_${column}`)

  alterColumn(table: string, old: SnapshotColumn, col: SnapshotColumn): string[] {
    if (generatedChanged(old, col) || !!old.identity !== !!col.identity) {
      return [...this.dropColumn(table, old), this.addColumn(table, col)]
    }
    const T = this.table(table)
    const c = this.q(col.name)
    const typeChanged = old.type !== col.type
    const nullChanged = old.nullable !== col.nullable
    // A default constraint blocks changing the type of its column, so it is dropped and added again.
    const redefine = typeChanged || normalize(old.default ?? '') !== normalize(col.default ?? '')
    const out: string[] = []
    if (redefine && old.defaultName) out.push(`alter table ${T} drop constraint ${this.q(old.defaultName)}`)
    if (typeChanged || nullChanged) {
      out.push(`alter table ${T} alter column ${c} ${col.type} ${col.nullable ? 'null' : 'not null'}`)
    }
    if (redefine && col.default !== null) {
      out.push(`alter table ${T} add constraint ${this.defaultName(table, col.name)} default ${col.default} for ${c}`)
    }
    return out
  }

  override createView(view: SnapshotView, replace = false): string {
    return view.definition.replace(VIEW_HEAD, `create ${replace ? 'or alter ' : ''}view ${this.table(view.name)}`)
  }

  override addColumn(table: string, c: SnapshotColumn): string {
    return `alter table ${this.table(table)} add ${this.columnDef(table, c)}`
  }

  override dropColumn(table: string, c: SnapshotColumn): string[] {
    const drop = super.dropColumn(table, c)
    return c.defaultName ? [`alter table ${this.table(table)} drop constraint ${this.q(c.defaultName)}`, ...drop] : drop
  }
}

const CHARACTER = /char|text/i
const GUID = /^uniqueidentifier/i

export const mssqlCompare: CompareHook = {
  async writableColumns(session, ref) {
    const table = mssqlSql.stringLiteral(`${q(ref.schema)}.${q(ref.table)}`)
    const rows = await query(
      session,
      `select c.name, c.is_identity as is_identity, c.is_computed as is_computed, type_name(c.system_type_id) as type
       from sys.columns c where c.object_id = object_id(${table})`,
    )
    const generated = new Set<string>()
    const identity = new Map<string, string>()
    for (const r of rows) {
      if (flag(r.is_computed) || r.type === 'timestamp') generated.add(String(r.name))
      if (flag(r.is_identity)) identity.set(String(r.name), 'identity')
    }
    return { generated, identity }
  },
  unsupportedType: /^(geometry|geography|xml|sql_variant|hierarchyid)/i,
  guidType: GUID,
  keyOrder(column, type) {
    if (GUID.test(type)) return `cast(${column} as char(36)) collate Latin1_General_100_BIN2`
    return CHARACTER.test(type) ? `${column} collate Latin1_General_100_BIN2` : column
  },
  identityInsert: (table, kinds) =>
    kinds.length ? { before: `set identity_insert ${table} on;`, after: `set identity_insert ${table} off;` } : {},
  schema: {
    snapshot,
    ddl: (schema) => new MssqlDdl(mssqlSql, schema),
    // Seed and increment cannot be altered, so only whether there is an identity counts.
    identity: (identity) => !!identity,
    // The text of the view is kept as created, so the name in `create view` does not count.
    viewBody: (definition) => definition.replace(VIEW_HEAD, ''),
  },
}
