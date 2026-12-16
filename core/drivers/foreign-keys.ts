// Groups the per-column foreign key rows of catalog queries into one entry per foreign key, for the drivers
import type { ForeignKeyInfo } from '../types/index.ts'

/** One row per FK column, in column order. */
export interface ForeignKeyRow {
  name: string
  schema: string
  table: string
  col: string
  ref_schema: string
  ref_table: string
  ref_col: string
}

/** Turns rows with one FK column each into one entry per foreign key (rows of a key must be adjacent). */
export function groupForeignKeys(rows: ForeignKeyRow[]): ForeignKeyInfo[] {
  const keys = new Map<string, ForeignKeyInfo>()
  for (const r of rows) {
    const id = JSON.stringify([r.schema, r.table, r.name])
    let key = keys.get(id)
    if (!key) {
      key = {
        name: r.name,
        schema: r.schema,
        table: r.table,
        columns: [],
        refSchema: r.ref_schema,
        refTable: r.ref_table,
        refColumns: [],
      }
      keys.set(id, key)
    }
    key.columns.push(r.col)
    key.refColumns.push(r.ref_col)
  }
  return [...keys.values()]
}

/** A foreign key row of Oracle and SAP HANA, whose unquoted column aliases come back in upper case. */
export const upperCaseForeignKeyRow = (r: Record<string, unknown>): ForeignKeyRow => ({
  name: r.NAME as string,
  schema: r.schema as string,
  table: r.table as string,
  col: r.COL as string,
  ref_schema: r.REF_SCHEMA as string,
  ref_table: r.REF_TABLE as string,
  ref_col: r.REF_COL as string,
})
