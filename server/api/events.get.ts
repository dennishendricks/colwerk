// Server-sent events for the editor windows: `open-query` (see server/utils/editor.ts) to the main window; the stream
// of each window also tells that the window is still there (see server/utils/windows.ts).

// A comment now and then: a peer that is gone without closing the connection is noticed when the write fails.
const PING_MS = 30_000

/** The tab sessions of the tabs the window saved in the workspace. */
async function closeWindowTabs(window: string) {
  const tabs = (await getWorkspace()).windows[window]?.tabs ?? []
  const ids = tabs.map((tab) => (tab as { id?: unknown }).id).filter((id): id is string => typeof id === 'string')
  await workbench.closeTabs(ids)
}

export default defineEventHandler((event) => {
  const { window } = getQuery(event)
  const label = typeof window === 'string' && window ? window.slice(0, 100) : 'main'
  const encoder = new TextEncoder()
  let off = () => {}
  let ended = () => {}
  let ping: ReturnType<typeof setInterval> | undefined
  setResponseHeaders(event, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
  return new ReadableStream<Uint8Array>({
    start(controller) {
      // A first comment sends the headers right away, so the client knows it is connected.
      controller.enqueue(encoder.encode(': connected\n\n'))
      ping = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': ping\n\n'))
        } catch {
          clearInterval(ping)
        }
      }, PING_MS)
      ended = windowConnected(label, closeWindowTabs)
      if (label !== 'main') return
      off = onOpenQuery((request) =>
        controller.enqueue(encoder.encode(`event: open-query\ndata: ${JSON.stringify(request)}\n\n`)),
      )
    },
    cancel() {
      clearInterval(ping)
      off()
      ended()
    },
  })
})
