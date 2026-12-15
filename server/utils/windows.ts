// Editor windows connected to /api/events: the tab sessions of a window whose stream ended and did not come back
// within WINDOW_GRACE_MS are closed (browser tab closed, webview crashed); a reload comes back in time.

const WINDOW_GRACE_MS = 60_000

// Open streams per window label: several browser tabs of the self-hosted binary are all `main`.
const streams = new Map<string, number>()
const gone = new Map<string, ReturnType<typeof setTimeout>>()

/** Counts a stream of the window; the returned function ends it, and `closeTabs` runs once the window is gone. */
export function windowConnected(window: string, closeTabs: (window: string) => Promise<void>): () => void {
  clearTimeout(gone.get(window))
  gone.delete(window)
  streams.set(window, (streams.get(window) ?? 0) + 1)
  return () => {
    const left = streams.get(window)! - 1
    if (left) return void streams.set(window, left)
    streams.delete(window)
    const timer = setTimeout(() => {
      gone.delete(window)
      closeTabs(window).catch(() => {})
    }, WINDOW_GRACE_MS)
    timer.unref?.()
    gone.set(window, timer)
  }
}
