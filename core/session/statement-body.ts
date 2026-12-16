// Bodies of the statement requests of a tab (/api/tabs/:id/…) as zod schemas, shared by the server routes and the app
import { z } from 'zod'
import { paramTypes } from '../sql/params.ts'

const MAX_TIMEOUT = 86_400
const MAX_ROW_LIMIT = 100_000
const required = 'connectionId and sql are required'

/** A whole number from 1 to `max`; `fallback` when it is not set or not a number. */
const clamped = (fallback: number, max: number) =>
  z
    .custom<number | null>()
    .optional()
    .transform((v) => Math.min(Math.max(Math.trunc(Number(v) || fallback), 1), max))

/** Database other than the connection's default; undefined (or empty) is the default. */
export const databaseField = z
  .string({ error: 'Invalid database' })
  .nullish()
  .transform((d) => d || undefined)

/** Bound variables of a query (core/sql/params.ts): by name, each with a type and a string value or null. */
export const paramsField = z
  .record(
    z.string(),
    z.object(
      {
        type: z.enum(paramTypes, { error: 'Invalid params' }),
        value: z.string({ error: 'Invalid params' }).nullable(),
      },
      { error: 'Invalid params' },
    ),
    { error: 'Invalid params' },
  )
  .nullish()
  .transform((p) => p ?? undefined)

/** Timeout of a statement in seconds. */
export const timeoutField = clamped(60, MAX_TIMEOUT)

export const statementBody = z.object({
  connectionId: z.string({ error: required }),
  database: databaseField,
  sql: z.string({ error: required }).refine((s) => s.trim() !== '', required),
  params: paramsField,
  timeout: timeoutField,
  /** Rows of a result to send; only where the route reads rows. */
  rowLimit: clamped(200, MAX_ROW_LIMIT),
})

export type StatementBody = z.input<typeof statementBody>
