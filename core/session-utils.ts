// Helpers around an open database session, shared by the workbench and the plan queries.
import { AppError, type Session } from './types.ts'

// Error codes meaning the connection itself is gone; the session is dropped and reopened on next use.
export const CONNECTION_LOST = new Set([
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
  'ESOCKET',
  'ECONNCLOSED',
  'PROTOCOL_CONNECTION_LOST',
  '57P01',
  '08006',
  '08003',
  // Oracle (node-oracledb thin): connection broken, connection closed, end-of-file on the communication channel.
  'NJS-500',
  'NJS-003',
  'ORA-03113',
  'ORA-03114',
  'ORA-03135',
  // HANA (hdb): the client's connection is closed.
  'EHDBCLOSE',
])

/** Cancels the statement when it has not finished after `timeoutSeconds`. */
export async function withTimeout<T>(s: Session, timeoutSeconds: number, fn: () => Promise<T>): Promise<T> {
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    s.cancel().catch(() => {})
  }, timeoutSeconds * 1000)
  try {
    return await fn()
  } catch (e) {
    if (timedOut) {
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

/** The session, whose `close` also gives back its share of the SSH tunnel. */
export function releasing(session: Session, release: () => void): Session {
  return {
    execute: (sql, options) => session.execute(sql, options),
    stream: (sql, sink) => session.stream(sql, sink),
    cancel: () => session.cancel(),
    transactionState: () => session.transactionState(),
    introspect: (request) => session.introspect(request),
    sessions: session.sessions && (() => session.sessions!()),
    stopSession: session.stopSession && ((id, action) => session.stopSession!(id, action)),
    close: () => session.close().finally(release),
  }
}
