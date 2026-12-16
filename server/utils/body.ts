// Request bodies checked with zod schemas: the first issue answers 400 with its message (and the key of its UI text)
import { isAbsolute } from 'node:path'
import { type SessionKey, statementBody } from '#core'
import type { H3Event } from 'h3'
import { z } from 'zod'

/** 400 with the first issue's message; custom issues carry `{ key, params }` of their UI text (see AppError). */
function issueError(error: z.ZodError) {
  const [issue] = error.issues
  return createError({
    statusCode: 400,
    message: issue!.message,
    data: issue!.code === 'custom' ? (issue!.params as { key: string } | undefined) : undefined,
  })
}

/** A path chosen in a native dialog (`/api/dialog`), so any absolute path. */
export const absolutePath = (message = 'path must be an absolute path') =>
  z.string({ error: message }).refine(isAbsolute, message)

/** `value` as `schema` parses it, else a 400 error. */
export function parseWith<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value)
  if (!result.success) throw issueError(result.error)
  return result.data
}

/** The request body as `schema` parses it, else a 400 error; an empty body is `{}`. */
export async function readBodyWith<S extends z.ZodType>(event: H3Event, schema: S): Promise<z.output<S>> {
  const result = await readValidatedBody(event, (body) => schema.safeParse(body ?? {}))
  if (!result.success) throw issueError(result.error)
  return result.data
}

/**
 * Body of a statement request of a tab (/api/tabs/:id/…, core/session/statement-body.ts) with the route's `extra`
 * fields: timeout (`seconds`) and row limit (`limit`) clamped, an empty database the connection's default (`db`);
 * `key` is the tab's session.
 */
export async function readStatementBody<S extends z.ZodRawShape = Record<never, never>>(event: H3Event, extra?: S) {
  const body = await readBodyWith(event, statementBody.and(z.object(extra ?? ({} as S))))
  const { database: db, timeout: seconds, rowLimit: limit } = body
  const tabId = getRouterParam(event, 'id')!
  const key: SessionKey = { connectionId: body.connectionId, database: db, owner: tabId }
  return { ...body, tabId, key, db, seconds, limit }
}
