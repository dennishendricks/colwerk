// What the app icon shows (Dock, taskbar) for the queries, exports and imports of the windows: badge and progress bar

/** What a window is running. */
export interface WindowActivity {
  /** Number of running queries. */
  queries: number
  /** Running exports and imports: the part done, null if unknown. */
  transfers: (number | null)[]
  /** An export is being cancelled. */
  cancelling: boolean
  /** How the last long run ended while the window was in the background, until it has the focus again. */
  ended?: 'error' | 'cancelled'
}

export interface IconState {
  /** 0: no badge. */
  badge: number
  bar: 'none' | 'normal' | 'indeterminate' | 'paused' | 'error'
  /** 0 to 100, unless the bar is hidden or indeterminate. */
  percent?: number
}

export function iconState(windows: WindowActivity[]): IconState {
  const badge = windows.reduce((n, w) => n + w.queries, 0)
  const transfers = windows.flatMap((w) => w.transfers)
  const known = transfers.filter((f) => f !== null)
  if (known.length) {
    const percent = Math.floor((known.reduce((a, b) => a + b, 0) / known.length) * 100)
    return { badge, bar: windows.some((w) => w.cancelling) ? 'paused' : 'normal', percent }
  }
  if (badge || transfers.length) return { badge, bar: 'indeterminate' }
  if (windows.some((w) => w.ended === 'error')) return { badge, bar: 'error', percent: 100 }
  if (windows.some((w) => w.ended === 'cancelled')) return { badge, bar: 'paused', percent: 100 }
  return { badge, bar: 'none' }
}
