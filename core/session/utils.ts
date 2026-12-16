// Helpers around an open database session, shared by the workbench and the plan queries.
import { engines } from '../../engines/index.ts'
import { AppError, type Session } from '../types/index.ts'

// Error codes meaning the connection itself is gone; the session is dropped and reopened on next use. Socket errors
// of Node, and those the engines name in their manifests.
export const CONNECTION_LOST = new Set([
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
  // Colwerk's own: a statement that settled neither after its timeout nor after its cancel (withTimeout), a session
  // found lost after idling (Workbench.runTab).
  'ECONNLOST',
  ...Object.values(engines).flatMap((e) => e.connectionLost ?? []),
])

// Time a statement gets to settle after its cancel; then the session is given up as lost (cancelling runs through a
// second connection on some servers, which fails too when the network is gone).
export const CANCEL_GRACE_MS = 5_000

// Time `close` gets before the session is left to itself (a dead socket can keep `end()` waiting for good).
export const CLOSE_TIMEOUT_MS = 3_000

/**
 * Cancels the statement when it has not finished after `timeoutSeconds`. If it has not settled CANCEL_GRACE_MS after
 * the cancel either, rejects with ECONNLOST (in CONNECTION_LOST), so the caller drops the session.
 */
export async function withTimeout<T>(s: Session, timeoutSeconds: number, fn: () => Promise<T>): Promise<T> {
  let timedOut = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const lost = new AppError(
    'timeoutLost',
    `Query did not finish within ${timeoutSeconds} s and could not be cancelled; the connection was closed`,
    { code: 'ECONNLOST', params: { seconds: timeoutSeconds } },
  )
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true
      s.cancel().catch(() => {})
      timer = setTimeout(() => reject(lost), CANCEL_GRACE_MS)
    }, timeoutSeconds * 1000)
  })
  try {
    return await Promise.race([fn(), deadline])
  } catch (e) {
    if (timedOut && e !== lost) {
      throw new AppError('timeout', `Query did not finish within ${timeoutSeconds} s and was cancelled`, {
        code: 'ETIMEOUT',
        params: { seconds: timeoutSeconds },
      })
    }
    throw e
  } finally {
    clearTimeout(timer)
  }
}

/** Closes the session (or cursor), but waits at most `ms` for it; a session still closing is left to itself. */
export async function closeWithin(s: { close(): Promise<void> }, ms = CLOSE_TIMEOUT_MS): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const given = new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))
  try {
    await Promise.race([s.close(), given])
  } finally {
    clearTimeout(timer)
  }
}

/** The session, whose `close` also gives back its share of the SSH tunnel. */
export function releasing(session: Session, release: () => void): Session {
  return {
    execute: (sql, options) => session.execute(sql, options),
    stream: (sql, sink) => session.stream(sql, sink),
    cancel: () => session.cancel(),
    transactionState: () => session.transactionState(),
    catalog: session.catalog,
    introspect: session.introspect && ((request) => session.introspect!(request)),
    sessions: session.sessions && (() => session.sessions!()),
    stopSession: session.stopSession && ((id, action) => session.stopSession!(id, action)),
    close: () => session.close().finally(release),
  }
}
