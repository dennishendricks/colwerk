// Desktop app only: the native application menu (menu bar on macOS, window menu on Windows and Linux). In the
// browser there is no such menu and these functions do nothing.
import { getCurrentWindow } from '@tauri-apps/api/window'
import { createMenu, isDesktop, type MenuEntry } from './desktop'

/** An application menu entry: items name their handler by id instead of carrying an action. */
export type ApplicationMenuItem =
  | { id: string; label: string; enabled?: boolean; checked?: boolean; accelerator?: string }
  | { label: string; items: ApplicationMenuItem[] }
  | Extract<MenuEntry, { role: string }>
  | 'separator'

const sources = new Set<() => Partial<Record<string, () => unknown>>>()

/** Handlers for menu item ids, registered while the calling component is mounted. */
export function defineMenuHandlers(handlers: MaybeRefOrGetter<Partial<Record<string, () => unknown>>>) {
  const get = () => toValue(handlers)
  sources.add(get)
  onBeforeUnmount(() => sources.delete(get))
}

/** Calls the handlers of a menu item id, as clicking the item would (also used by the guided tours). */
export function runMenuAction(id: string) {
  for (const get of sources) get()[id]?.()
}

let shown: ApplicationMenuItem[] = []
let current = ''
let queue = Promise.resolve()
// Each window sets its own menu, whose items act on that window: only the focused window's menu is shown.
let focused = true
// Set while the menu changed without being shown, as the window had no focus.
let stale = false
const OWNER = 'colwerk.applicationMenu'
if (isDesktop) {
  const { label } = getCurrentWindow()
  void getCurrentWindow().onFocusChanged(({ payload }) => {
    focused = payload
    if (focused && shown.length && (stale || localStorage.getItem(OWNER) !== label)) setApplicationMenu(shown, true)
  })
}

function withActions(entry: ApplicationMenuItem): MenuEntry {
  if (entry === 'separator' || 'role' in entry) return entry
  if ('items' in entry) return { label: entry.label, items: entry.items.map(withActions) }
  const { id, ...item } = entry
  return {
    ...item,
    action: () => {
      runMenuAction(id)
      // A check item toggles itself when clicked, also when its handler changes nothing: the menu is set again,
      // showing the state the handler left.
      if (entry.checked !== undefined) setApplicationMenu(shown, true)
    },
  }
}

/** Sets the menu; it is only rebuilt when it actually changes, not on every reactive update (e.g. each keystroke). */
export function setApplicationMenu(menu: ApplicationMenuItem[], force = false) {
  const json = JSON.stringify(menu)
  if (!isDesktop || (json === current && !force)) return
  current = json
  shown = menu
  stale = !focused
  if (stale) return
  // One after another, so the last menu set is the one shown.
  queue = queue
    .then(async () => {
      const previous = await (await createMenu(menu.map(withActions))).setAsAppMenu()
      localStorage.setItem(OWNER, getCurrentWindow().label)
      await previous?.close()
    })
    .catch((e) => console.error('Application menu:', e))
}
