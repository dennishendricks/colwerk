// Desktop app: shows the running queries, exports and imports at the app icon (badge, progress bar). On macOS and Linux
// the icon belongs to all windows, so each window tells the others what it runs; on Windows each has its own.
import type { WindowActivity } from '~/utils/app-icon'
import { runningImport } from './import'
import { runOf } from './tab-run'

// Shorter runs do not show up, so the icon does not flicker.
const SHOW_AFTER_MS = 1000

/** How the last long run ended while this window was in the background (run-notify.ts). */
export const endedInBackground = ref<WindowActivity['ended']>()

export function useAppIcon() {
  if (!isDesktop) return
  const { tabs } = useTabs()

  const activity = computed((): WindowActivity => {
    const runs = tabs.value.map((tab) => runOf(tab))
    const exports = runs.flatMap((run) => run.exportProgress ?? [])
    return {
      queries: runs.filter((run) => run.running).length,
      transfers: [
        ...exports.map((p) => fraction(p) ?? null),
        ...(runningImport.value ? [(runningImport.value.source && fraction(runningImport.value.source)) ?? null] : []),
      ],
      cancelling: runs.some((run) => run.exportProgress && run.exporting === 'cancelled'),
    }
  })
  const active = computed(() => activity.value.queries + activity.value.transfers.length > 0)
  const shown = ref(false)
  watch(active, (now, _, onCleanup) => {
    if (!now) return void (shown.value = false)
    const timer = setTimeout(() => (shown.value = true), SHOW_AFTER_MS)
    onCleanup(() => clearTimeout(timer))
  })
  const own = computed((): WindowActivity => ({
    ...(shown.value ? activity.value : { queries: 0, transfers: [], cancelling: false }),
    ended: endedInBackground.value,
  }))

  const others = ref(new Map<string, WindowActivity>())
  const state = computed(() => iconState([own.value, ...others.value.values()]))
  // Compared as text: polling the progress makes new objects with the same content.
  watch(
    () => JSON.stringify(state.value),
    () => void showAtAppIcon(state.value),
  )
  window.addEventListener('focus', () => (endedInBackground.value = undefined))

  if (ICON_PER_WINDOW) return
  const channel = new BroadcastChannel('colwerk-activity')
  // Without an activity: a new window asking for those of the others.
  const post = (message: { window: string; activity?: WindowActivity; closed?: boolean }) =>
    channel.postMessage(message)
  const tell = () => post({ window: windowLabel, activity: JSON.parse(JSON.stringify(own.value)) })
  channel.onmessage = ({ data }: MessageEvent<Parameters<typeof post>[0]>) => {
    if (data.closed) others.value.delete(data.window)
    else if (data.activity) others.value.set(data.window, data.activity)
    else tell()
  }
  watch(() => JSON.stringify(own.value), tell)
  window.addEventListener('pagehide', () => post({ window: windowLabel, closed: true }))
  post({ window: windowLabel })
}
