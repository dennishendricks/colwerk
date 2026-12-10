// Runtime-agnostic contracts shared by drivers, the server layer and (type-only) the UI, one file per topic.
import type { Dialect } from '../../engines/index.ts'

/** An engine (engines/<name>/index.ts); `SplitDialect` names the SQL it speaks. */
export type { Dialect }

export * from './connection.ts'
export * from './engine.ts'
export * from './results.ts'
export * from './introspection.ts'
export * from './session.ts'
export * from './errors.ts'
