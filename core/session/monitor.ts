// Session monitor of a connection: the server's sessions and stopping them, in a session of its own per connection
import { AppError, type ServerSession, type SessionAction } from '../types/index.ts'
import type { SessionKey } from './session-key.ts'
import { withTimeout } from './utils.ts'
import type { Workbench } from './workbench.ts'

const MONITOR_TIMEOUT = 15

// Not the metadata session: it may be waiting on the very locks the monitor is there to look into.
const monitorKey = (connectionId: string): SessionKey => ({ connectionId, owner: connectionId, purpose: 'monitor' })

/** The server's sessions. */
export function serverSessions(wb: Workbench, connectionId: string): Promise<ServerSession[]> {
  return wb.runTab(monitorKey(connectionId), (s) =>
    withTimeout(s, MONITOR_TIMEOUT, async () => {
      if (!s.sessions) throw new AppError('sessionsUnsupported', 'The database has no session monitor.')
      return s.sessions()
    }),
  )
}

/** Cancels the running statement of a server session, or terminates it. */
export function stopServerSession(
  wb: Workbench,
  connectionId: string,
  id: string,
  action: SessionAction,
): Promise<void> {
  return wb.runTab(monitorKey(connectionId), (s) =>
    withTimeout(s, MONITOR_TIMEOUT, async () => {
      if (!s.stopSession) throw new AppError('sessionsUnsupported', 'The database has no session monitor.')
      return s.stopSession(id, action)
    }),
  )
}

export function closeMonitor(wb: Workbench, connectionId: string): Promise<void> {
  return wb.close(connectionId, 'monitor')
}
