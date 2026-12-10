// Query variables `${name}`: finding and substituting them before a query runs
import type { VariableUse } from '../../core/sql/params.ts'

// Finding them lives in core (the drivers bind variables as parameters); re-exported for the app's auto-imports.
export { findVariables, paramTypes, type VariableUse } from '../../core/sql/params.ts'

/** The distinct names in order of first use. */
export const variableNames = (uses: VariableUse[]) => [...new Set(uses.map((u) => u.name))]

/** `sql` with each of `uses` replaced by its value, as plain text. */
export function substituteVariables(sql: string, uses: VariableUse[], values: Record<string, string>): string {
  let out = ''
  let at = 0
  for (const u of uses) {
    out += sql.slice(at, u.from) + (values[u.name] ?? '')
    at = u.to
  }
  return out + sql.slice(at)
}

/** Maps an offset in the substituted SQL back to `sql`; inside a substituted value it is the start of the `${…}`. */
export function originalOffset(uses: VariableUse[], values: Record<string, string>, position: number): number {
  let shift = 0
  for (const u of uses) {
    const start = u.from + shift
    const end = start + (values[u.name] ?? '').length
    if (position < start) break
    if (position < end) return u.from
    shift += end - start - (u.to - u.from)
  }
  return position - shift
}
