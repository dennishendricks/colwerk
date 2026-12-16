// Contract of a dialect's compare hook (engines/<name>/compare.ts, part of its runtime): the catalog queries and SQL of
// the data and schema compare that differ by engine, and the DDL renderer the schema compare's hooks extend.
import type { SqlDialect } from '../engine/dialect.ts'
import type { CellValue, Session } from '../types/index.ts'
import type { Snapshot } from './snapshot.ts'
import { normalize } from './sql.ts'
import type { SnapshotColumn, SnapshotConstraint, SnapshotTable, SnapshotView, TableRef } from './types.ts'

/** Columns the sync script must not write (generated, computed) and identity columns with their kind. */
export interface WritableColumns {
  generated: Set<string>
  identity: Map<string, string>
}

export interface CompareHook {
  // Data compare (core/compare/data.ts)
  /** Columns of a table that cannot be written and its identity columns; undefined: every column can be written. */
  writableColumns?(session: Session, ref: TableRef): Promise<WritableColumns>
  /** Column types whose values cannot be compared. */
  unsupportedType?: RegExp
  /**
   * `order by` expression of a key column (`column` quoted) that is not numeric, in binary order so that the database
   * agrees with compareKeys; undefined: the column itself.
   */
  keyOrder?(column: string, type: string): string
  /** Types of GUID keys, which compare ignoring case. */
  guidType?: RegExp
  /** Literal of a value where the dialect's `literal()` does not fit; undefined: the dialect's. */
  literal?(value: CellValue, type: string): string | undefined
  /**
   * How rows are inserted into `table` together with the values of its identity columns (`kinds` of their
   * WritableColumns.identity): `clause` after the column list, `before` and `after` around the inserts.
   */
  identityInsert?(table: string, kinds: string[]): { clause?: string; before?: string; after?: string }
  /** Schema compare (core/compare/index.ts); undefined: only data compare. */
  schema?: SchemaCompareHook
}

export interface SchemaCompareHook {
  /** Tables, views and skipped objects of `schema`; definitions use the schema as written. */
  snapshot(session: Session, schema: string): Promise<Snapshot>
  /** Renders the statements of the deploy script for the target `schema`. */
  ddl(schema: string): Ddl
  /** What of a column's identity is compared; undefined: all of it. */
  identity?(identity: string | null): unknown
  /** The part of a view's definition that is compared; undefined: all of it. */
  viewBody?(definition: string): string
}

/** The generated expression of a column changes (or whether it is stored). */
export function generatedChanged(old: SnapshotColumn, col: SnapshotColumn): boolean {
  const text = (v: string | null | undefined) => normalize(v ?? '')
  return (
    text(old.generated?.expression) !== text(col.generated?.expression) ||
    old.generated?.stored !== col.generated?.stored
  )
}

/** Statements of a deploy script for one engine; names are those of the target schema. Methods differ by engine. */
export abstract class Ddl {
  constructor(
    protected d: SqlDialect,
    protected schema: string,
  ) {}

  /** Changed views are dropped and created again (with the views that depend on them) instead of replaced. */
  dropsChangedViews = false

  q = (name: string) => this.d.quoteIdent(name)
  table = (name: string) => `${this.q(this.schema)}.${this.q(name)}`

  /** Column definition after its name, as in CREATE TABLE and ADD COLUMN. */
  abstract columnDef(table: string, c: SnapshotColumn): string

  /** Brings the column `old` of the target to the definition `col` of the source. */
  abstract alterColumn(table: string, old: SnapshotColumn, col: SnapshotColumn): string[]

  constraintDef(c: SnapshotConstraint): string {
    return `constraint ${this.q(c.name)} ${c.definition}`
  }

  /** CREATE TABLE; foreign keys come later in the script (`inlineForeign` for the display text). */
  createTable(table: SnapshotTable, inlineForeign: boolean): string {
    const lines = [
      ...table.columns.map((c) => this.columnDef(table.name, c)),
      ...table.constraints.filter((c) => inlineForeign || c.type !== 'foreign').map((c) => this.constraintDef(c)),
    ]
    return `create table ${this.table(table.name)} (\n  ${lines.join(',\n  ')}\n)`
  }

  dropTable(name: string): string {
    return `drop table ${this.table(name)}`
  }

  createView(view: SnapshotView, replace = false): string {
    return `create ${replace ? 'or replace ' : ''}view ${this.table(view.name)} as ${view.definition}`
  }

  dropView(name: string): string {
    return `drop view ${this.table(name)}`
  }

  addColumn(table: string, c: SnapshotColumn): string {
    return `alter table ${this.table(table)} add column ${this.columnDef(table, c)}`
  }

  dropColumn(table: string, c: SnapshotColumn): string[] {
    return [`alter table ${this.table(table)} drop column ${this.q(c.name)}`]
  }

  addConstraint(table: string, c: SnapshotConstraint): string {
    return `alter table ${this.table(table)} add ${this.constraintDef(c)}`
  }

  dropConstraint(table: string, c: SnapshotConstraint): string {
    return `alter table ${this.table(table)} drop constraint ${this.q(c.name)}`
  }

  dropIndex(table: string, name: string): string {
    return `drop index ${this.q(name)} on ${this.table(table)}`
  }
}
