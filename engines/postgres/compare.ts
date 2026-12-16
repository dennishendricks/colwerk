// Server only: PostgreSQL's data and schema compare: catalog snapshot, writable columns, key order and the DDL of the
// deploy script
import { type CompareHook, Ddl, generatedChanged, type WritableColumns } from '../../core/compare/hook.ts'
import { buildTables, groupByTable, type Snapshot, toViews } from '../../core/compare/snapshot.ts'
import { flag, normalize, query } from '../../core/compare/sql.ts'
import type { SnapshotColumn, SnapshotConstraint, SnapshotView, TableRef } from '../../core/compare/types.ts'
import { AppError, type Session } from '../../core/types/index.ts'
import { postgresSql } from './dialect.ts'

const CONSTRAINT_TYPES = { p: 'primary', u: 'unique', c: 'check', f: 'foreign', x: 'unique' } as const

async function snapshot(session: Session, schema: string): Promise<Snapshot> {
  const [server] = await query<{ version: number }>(
    session,
    `select current_setting('server_version_num')::int as version`,
  )
  if (server!.version < 120000)
    throw new AppError('comparePostgresVersion', 'Schema compare needs PostgreSQL 12 or later.')
  const S = postgresSql.stringLiteral(schema)
  const tables = await query<{ name: string }>(
    session,
    `select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = ${S} and c.relkind in ('r','p') and not c.relispartition order by 1`,
  )
  const columns = await query<{
    table_name: string
    name: string
    type: string
    nullable: boolean
    default: string | null
    identity: string | null
    generated: string | null
    stored: boolean
    serial: boolean
  }>(
    session,
    `select c.relname as table_name, a.attname as name, format_type(a.atttypid, a.atttypmod) as type, not a.attnotnull as nullable,
       case when a.attgenerated = '' then pg_get_expr(d.adbin, d.adrelid) end as "default",
       case a.attidentity when 'a' then 'always' when 'd' then 'by default' end as identity,
       case when a.attgenerated in ('s', 'v') then pg_get_expr(d.adbin, d.adrelid) end as generated, a.attgenerated = 's' as stored,
       pg_get_serial_sequence(format('%I.%I', n.nspname, c.relname), a.attname) is not null and a.attidentity = '' as serial
     from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
     left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
     where n.nspname = ${S} and c.relkind in ('r','p') and not c.relispartition and a.attnum > 0 and not a.attisdropped
     order by c.relname, a.attnum`,
  )
  const constraints = await query<{
    table_name: string
    name: string
    type: keyof typeof CONSTRAINT_TYPES
    definition: string
    columns: string[]
  }>(
    session,
    `select c.relname as table_name, k.conname as name, k.contype as type, pg_get_constraintdef(k.oid, true) as definition,
       array(select a.attname::text from unnest(k.conkey) with ordinality u(n, i) join pg_attribute a on a.attrelid = k.conrelid and a.attnum = u.n order by u.i) as columns
     from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = ${S} and k.contype in ('p','u','c','f','x') and c.relkind in ('r','p') and not c.relispartition and k.conparentid = 0
     order by 1, 2`,
  )
  const indexes = await query<{ table_name: string; name: string; definition: string }>(
    session,
    `select c.relname as table_name, ic.relname as name, pg_get_indexdef(i.indexrelid) as definition
     from pg_index i join pg_class ic on ic.oid = i.indexrelid join pg_class c on c.oid = i.indrelid join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = ${S} and c.relkind in ('r','p') and not c.relispartition
       and not exists (select 1 from pg_constraint k where k.conindid = i.indexrelid and k.contype in ('p','u','x'))
     order by 1, 2`,
  )
  const views = await query<{ name: string; definition: string }>(
    session,
    `select c.relname as name, pg_get_viewdef(c.oid, true) as definition from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = ${S} and c.relkind = 'v' order by 1`,
  )
  // A view depends on the relations its rewrite rule references.
  const viewDependencies = await query<{ table_name: string; dependency: string }>(
    session,
    `select distinct v.relname as table_name, d.relname as dependency
     from pg_depend dep join pg_rewrite r on r.oid = dep.objid
     join pg_class v on v.oid = r.ev_class join pg_namespace n on n.oid = v.relnamespace
     join pg_class d on d.oid = dep.refobjid join pg_namespace dn on dn.oid = d.relnamespace
     where dep.classid = 'pg_rewrite'::regclass and dep.refclassid = 'pg_class'::regclass
       and n.nspname = ${S} and dn.nspname = ${S} and v.relkind = 'v' and d.relkind = 'v' and v.oid <> d.oid
     order by 1, 2`,
  )
  const dependsOn = groupByTable(viewDependencies, (d) => d.dependency)
  return {
    tables: buildTables(
      tables.map((t) => t.name),
      groupByTable(columns, (c) => {
        // The sequence of a serial column is created with it, so its default is not a difference.
        const serial = flag(c.serial)
        return {
          name: c.name,
          type: c.type,
          nullable: flag(c.nullable),
          default: serial && c.default?.startsWith('nextval(') ? null : c.default,
          identity: c.identity,
          serial: serial || undefined,
          generated: c.generated === null ? null : { expression: c.generated, stored: flag(c.stored) },
        }
      }),
      groupByTable(constraints, (k): SnapshotConstraint => ({ ...k, type: CONSTRAINT_TYPES[k.type] })),
      groupByTable(indexes, (i) => ({ name: i.name, definition: i.definition })),
    ),
    views: toViews(views.map((v) => ({ ...v, definition: v.definition.replace(/;\s*$/, '') }))).map((v) => ({
      ...v,
      dependsOn: dependsOn.get(v.name) ?? [],
    })),
    skipped: [],
  }
}

async function writableColumns(session: Session, ref: TableRef): Promise<WritableColumns> {
  const S = (s: string) => postgresSql.stringLiteral(s)
  const rows = await query(
    session,
    `select a.attname as name, a.attidentity as identity, a.attgenerated as generated
     from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = ${S(ref.schema)} and c.relname = ${S(ref.table)} and a.attnum > 0 and not a.attisdropped`,
  )
  const generated = new Set<string>()
  const identity = new Map<string, string>()
  for (const r of rows) {
    if (r.generated) generated.add(String(r.name))
    if (r.identity) identity.set(String(r.name), r.identity === 'a' ? 'always' : 'by default')
  }
  return { generated, identity }
}

const SERIAL: Record<string, string> = { smallint: 'smallserial', integer: 'serial', bigint: 'bigserial' }

class PostgresDdl extends Ddl {
  // CREATE OR REPLACE VIEW cannot change the columns of a view.
  override dropsChangedViews = true

  columnDef(_table: string, c: SnapshotColumn): string {
    const serial = c.serial && SERIAL[c.type]
    const parts = [this.q(c.name), serial || c.type]
    if (c.generated)
      parts.push(`generated always as (${c.generated.expression}) ${c.generated.stored ? 'stored' : 'virtual'}`)
    else if (c.identity) parts.push(`generated ${c.identity} as identity`)
    if (c.default !== null && !c.generated) parts.push(`default ${c.default}`)
    if (!c.nullable) parts.push('not null')
    return parts.join(' ')
  }

  alterColumn(table: string, old: SnapshotColumn, col: SnapshotColumn): string[] {
    if (generatedChanged(old, col)) return [...this.dropColumn(table, old), this.addColumn(table, col)]
    const c = this.q(col.name)
    const at = `alter table ${this.table(table)} alter column ${c}`
    const out: string[] = []
    if (old.identity && !col.identity) out.push(`${at} drop identity`)
    if (old.type !== col.type) out.push(`${at} type ${col.type} using ${c}::${col.type}`)
    if (normalize(old.default ?? '') !== normalize(col.default ?? '')) {
      out.push(col.default === null ? `${at} drop default` : `${at} set default ${col.default}`)
    }
    if (old.nullable !== col.nullable) out.push(`${at} ${col.nullable ? 'drop' : 'set'} not null`)
    if (col.identity && old.identity !== col.identity) {
      out.push(old.identity ? `${at} set generated ${col.identity}` : `${at} add generated ${col.identity} as identity`)
    }
    return out
  }

  override createView(view: SnapshotView): string {
    return `create view ${this.table(view.name)} as\n${view.definition}`
  }

  // An index lives in the schema of its table.
  override dropIndex(_table: string, name: string): string {
    return `drop index ${this.table(name)}`
  }
}

export const postgresCompare: CompareHook = {
  writableColumns,
  unsupportedType: /\[\]|geometry|geography/i,
  keyOrder: (column, type) => (/char|text|name|citext/i.test(type) ? `${column} collate "C"` : column),
  // The driver parses JSON, so a string in a json column is a JSON string.
  literal: (value, type) =>
    typeof value === 'string' && /json/i.test(type) ? postgresSql.stringLiteral(JSON.stringify(value)) : undefined,
  identityInsert: (_table, kinds) => (kinds.includes('always') ? { clause: ' overriding system value' } : {}),
  schema: { snapshot, ddl: (schema) => new PostgresDdl(postgresSql, schema) },
}
