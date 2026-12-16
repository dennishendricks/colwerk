// Server only: SQLite's data compare: generated columns and the binary order of text keys
import type { CompareHook } from '../../core/compare/hook.ts'
import { query } from '../../core/compare/sql.ts'
import { sqliteSql } from './dialect.ts'

export const sqliteCompare: CompareHook = {
  async writableColumns(session, ref) {
    const S = (s: string) => sqliteSql.stringLiteral(s)
    const rows = await query(session, `select name, hidden from pragma_table_xinfo(${S(ref.table)}, ${S(ref.schema)})`)
    // Hidden 2 and 3 are generated columns.
    const generated = rows.filter((r) => r.hidden === 2 || r.hidden === 3).map((r) => String(r.name))
    return { generated: new Set(generated), identity: new Map() }
  },
  keyOrder: (column) => `${column} collate binary`,
}
