// Tells when a long query or export finishes out of view: a query by a toast with a link to its tab while the window
// has the focus, otherwise by a system notification (desktop app: Tauri's notification plugin, browser: the
// Notifications API); an export, which toasts its outcome itself, only by a system notification. In the background the app
// icon asks for attention too
import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification'
import { endedInBackground } from './app-icon'
import type { QueryTab } from './tabs'

export type RunOutcome = 'success' | 'error' | 'cancelled'
export type RunKind = 'query' | 'export'

const icons: Record<RunOutcome, string> = {
  success: 'i-lucide-circle-check',
  error: 'i-lucide-circle-alert',
  cancelled: 'i-lucide-circle-slash',
}
const colors = { success: 'success', error: 'error', cancelled: 'warning' } as const

/** Whether system notifications may be shown, asking once if nobody has decided yet. */
async function allowed(): Promise<boolean> {
  if (isDesktop) return (await isPermissionGranted()) || (await requestPermission()) === 'granted'
  if (typeof Notification === 'undefined' || Notification.permission === 'denied') return false
  return Notification.permission === 'granted' || (await Notification.requestPermission()) === 'granted'
}

/** After a query or export of `tab` that ran `durationMs` finished: notifies if it took long and was out of view. */
export async function notifyFinished(tab: QueryTab, kind: RunKind, outcome: RunOutcome, durationMs: number) {
  const { editor } = useSettings().settings.value
  const { tabs, activeTabId, shownTabIds } = useTabs()
  const focused = document.hasFocus()
  if (!editor.notify || durationMs < editor.notifyAfter * 1000) return
  if (focused && (kind === 'export' || shownTabIds.value.includes(tab.id))) return
  if (!focused) {
    // Needs no permission, unlike the notification.
    void requestAttention()
    if (outcome !== 'success') endedInBackground.value = outcome
  }
  const { t } = useNuxtApp().$i18n
  const title = t(`notify.${kind}.${outcome}`, { tab: tab.title })
  const body = formatDuration(durationMs)
  // The tab may have been closed meanwhile.
  const show = () => {
    if (tabs.value.some((x) => x.id === tab.id)) activeTabId.value = tab.id
  }

  if (!focused) {
    try {
      if (await allowed()) {
        // Desktop: the plugin offers no click handler there; a click brings the app to the front, without the tab.
        if (isDesktop) return sendNotification({ title, body })
        const notification = new Notification(title, { body, tag: tab.id })
        notification.onclick = () => {
          window.focus()
          show()
          notification.close()
        }
        return
      }
    } catch {
      // No system notification: the toast below waits in the window.
    }
  }
  if (kind === 'export') return
  useToast().add({
    title,
    description: body,
    icon: icons[outcome],
    color: colors[outcome],
    // Stays until the window is back in use.
    duration: focused ? undefined : 0,
    actions: [{ label: t('notify.show'), onClick: show }],
  })
}
