// The compare hooks of the dialects' runtimes (engines/drivers.ts); the engines never import this file, so it closes no
// import cycle with engines/<name>/compare.ts.
import { dialectRuntimes } from '../../engines/drivers.ts'
import type { SplitDialect } from '../sql/split.ts'
import { AppError } from '../types/index.ts'
import type { CompareHook, SchemaCompareHook } from './hook.ts'

const unsupported = () => new AppError('compareUnsupported', 'Comparing is not available for this database engine.')

/** The data compare of `dialect`. */
export function compareHook(dialect: SplitDialect): CompareHook {
  const hook = dialectRuntimes[dialect].compare
  if (!hook) throw unsupported()
  return hook
}

/** The schema compare of `dialect`. */
export function schemaHook(dialect: SplitDialect): SchemaCompareHook {
  const hook = compareHook(dialect).schema
  if (!hook) throw unsupported()
  return hook
}
