// Icons and detail texts of the schema tree's tables, sequences, triggers, types and checks, and its page size
import type { CheckInfo, SchemaObjectKind, SequenceInfo, TableInfo, TriggerInfo, TypeInfo } from '#core'

/** Tables of a schema and columns of a table the schema tree shows at first, and adds per "Show more". */
export const SCHEMA_TREE_PAGE = 500

export const OBJECT_ICONS: Record<SchemaObjectKind, string> = {
  sequences: 'i-lucide-arrow-down-0-1',
  triggers: 'i-lucide-zap',
  types: 'i-lucide-shapes',
  checks: 'i-lucide-shield-check',
}

export const tableIcon = (table: TableInfo) =>
  ({ table: 'i-lucide-table-2', view: 'i-lucide-eye', 'materialized view': 'i-lucide-scan-eye' })[table.kind]

/** Second column of a sequence, trigger, type or check: what it does or holds. */
export function objectDetail(o: SequenceInfo | TriggerInfo | TypeInfo | CheckInfo) {
  if ('expression' in o) return o.expression
  if ('event' in o) return `${o.table} · ${o.event}`
  if ('labels' in o) return o.labels?.join(', ') ?? o.definition ?? ''
  return ''
}
