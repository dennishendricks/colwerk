// Server only: DuckDB's data compare: nested types cannot be compared
import type { CompareHook } from '../../core/compare/hook.ts'

export const duckdbCompare: CompareHook = {
  unsupportedType: /\[\d*\]$|^(struct|map|union)\b/i,
}
