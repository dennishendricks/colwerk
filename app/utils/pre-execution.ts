// Dry run and plan check helpers from core, re-exported for the app's auto-imports.
export { dmlKind, dryRunDialects } from '../../core/sql/dml.ts'
export { planCheckDialects } from '../../engines/index.ts'
export type { PlanWarning } from '../../core/analysis/plan-check.ts'
