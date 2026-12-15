// Windows connected to /api/events: tab sessions of a window that is gone are closed after a grace period
import { jest, test } from 'bun:test'
import { assertEquals } from './assert.ts'
import { windowConnected } from '../server/utils/windows.ts'

test('the tabs of a window close only after its last stream ended and did not come back in time', () => {
  const closed: string[] = []
  const closeTabs = async (window: string) => void closed.push(window)
  jest.useFakeTimers()
  try {
    // Two browser tabs of the self-hosted binary are both `main`.
    const first = windowConnected('main', closeTabs)
    const second = windowConnected('main', closeTabs)
    first()
    jest.advanceTimersByTime(120_000)
    assertEquals(closed, [])
    // A reload: the stream ends and comes back within the grace period.
    second()
    jest.advanceTimersByTime(30_000)
    const reloaded = windowConnected('main', closeTabs)
    jest.advanceTimersByTime(120_000)
    assertEquals(closed, [])
    reloaded()
    jest.advanceTimersByTime(60_000)
    assertEquals(closed, ['main'])
    const other = windowConnected('window-2', closeTabs)
    other()
    jest.advanceTimersByTime(60_000)
    assertEquals(closed, ['main', 'window-2'])
  } finally {
    jest.useRealTimers()
  }
})
