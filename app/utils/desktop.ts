// Native parts of the desktop app (src-tauri) through Tauri's JS API: menus, the clipboard, file dialogs and the app
// icon. The page is served by the sidecar on 127.0.0.1, which src-tauri/capabilities allows to use them. In the browser
// (dev server, self-hosted binary) there are no native menus, and file dialogs open through the server
// (core/platform/dialog.ts).
import { isTauri } from '@tauri-apps/api/core'
import { LogicalPosition } from '@tauri-apps/api/dpi'
import {
  type CheckMenuItemOptions,
  Menu,
  type MenuItemOptions,
  type PredefinedMenuItemOptions,
  type SubmenuOptions,
} from '@tauri-apps/api/menu'
import { getCurrentWindow, ProgressBarStatus, UserAttentionType } from '@tauri-apps/api/window'
import { writeHtml, writeText } from '@tauri-apps/plugin-clipboard-manager'
import { open, save } from '@tauri-apps/plugin-dialog'
import { api } from './api'
import type { IconState } from './app-icon'

export const isDesktop = isTauri()

/** The window the page runs in: `main`, or `window-<n>` for tabs moved out of a window (src-tauri). */
export const windowLabel = isDesktop ? getCurrentWindow().label : 'main'

/** Items with `checked` show a checkmark. Roles are the platform's own items (see `PredefinedMenuItemOptions`). */
export type MenuEntry =
  | { label: string; action: () => unknown; enabled?: boolean; checked?: boolean; accelerator?: string }
  | { label: string; items: MenuEntry[] }
  | { role: NonNullable<Extract<PredefinedMenuItemOptions['item'], string>> }
  | 'separator'

type NativeItem = MenuItemOptions | CheckMenuItemOptions | PredefinedMenuItemOptions | SubmenuOptions

type Run = (action: () => unknown) => unknown

function native(entry: MenuEntry, run: Run): NativeItem {
  if (entry === 'separator') return { item: 'Separator' }
  if ('role' in entry) return { item: entry.role }
  if ('items' in entry) return { text: entry.label, items: entry.items.map((item) => native(item, run)) }
  const { label: text, action, enabled = true, checked, accelerator } = entry
  return { text, enabled, accelerator, action: () => run(action), ...(checked === undefined ? {} : { checked }) }
}

/** Builds a native menu; the previous one is released once replaced. `run` calls the chosen item's action. */
export function createMenu(entries: MenuEntry[], run: Run = (action) => action()): Promise<Menu> {
  return Menu.new({ items: entries.map((entry) => native(entry, run)) })
}

let context: Menu | undefined
// The last popup, settled once its menu closed: the next one waits for it, so a menu is never released while open.
let shown: Promise<unknown> = Promise.resolve()

/**
 * Shows a native context menu at the pointer (desktop app only); the chosen item's action runs. On Windows and macOS
 * `popup()` returns only once the menu closed and holds the main thread until then: the action waits for that, so
 * its own calls (clipboard, Tauri) do not run inside the menu's loop. On Linux `popup()` returns at once and the
 * action runs when chosen.
 */
export async function showContextMenu(e: MouseEvent, entries: MenuEntry[]): Promise<void> {
  e.preventDefault()
  const popup = shown.then(async () => {
    let open = true
    let chosen: (() => unknown) | undefined
    await context?.close()
    context = await createMenu(entries, (action) => (open ? (chosen = action) : action()))
    await context.popup(new LogicalPosition(e.clientX, e.clientY))
    open = false
    return chosen
  })
  shown = popup.catch(() => undefined)
  const action = await popup
  await action?.()
}

/**
 * Puts text on the clipboard. The desktop app writes it natively: WebKit refuses `navigator.clipboard` without a user
 * gesture, and actions of native menus and those that await a server call first have none.
 */
export function copyText(text: string): Promise<void> {
  return isDesktop ? writeText(text) : navigator.clipboard.writeText(text)
}

/** Puts a table on the clipboard: `html` for apps that paste formatted text, `text` for all others. */
export function copyTable(html: string, text: string): Promise<void> {
  if (isDesktop) return writeHtml(html, text)
  const blob = (content: string, type: string) => new Blob([content], { type })
  return navigator.clipboard.write([
    new ClipboardItem({ 'text/html': blob(html, 'text/html'), 'text/plain': blob(text, 'text/plain') }),
  ])
}

/** Asks for a file to open or save, or a folder; resolves with its absolute path, null if the user cancelled. */
export async function fileDialog(
  kind: 'open' | 'save' | 'folder',
  title: string,
  defaultName?: string,
): Promise<string | null> {
  if (isDesktop)
    return kind === 'save' ? save({ title, defaultPath: defaultName }) : open({ title, directory: kind === 'folder' })
  const { path } = await api('/api/dialog', {
    method: 'POST',
    timeout: false,
    body: { kind, title, defaultName },
  })
  return path
}

/** Windows: every window has its own taskbar button. macOS and Linux: the windows share the icon. */
export const ICON_PER_WINDOW = navigator.userAgent.includes('Windows')

const barStatus: Record<IconState['bar'], ProgressBarStatus> = {
  none: ProgressBarStatus.None,
  normal: ProgressBarStatus.Normal,
  // macOS and Linux would draw it as an empty bar; there the badge tells that something runs.
  indeterminate: ICON_PER_WINDOW ? ProgressBarStatus.Indeterminate : ProgressBarStatus.None,
  paused: ProgressBarStatus.Paused,
  error: ProgressBarStatus.Error,
}

/** Shows badge and progress bar at the app icon (desktop app only); Windows has no badge. */
export async function showAtAppIcon({ badge, bar, percent }: IconState): Promise<void> {
  const window = getCurrentWindow()
  // Not every Linux desktop has them.
  await window.setProgressBar({ status: barStatus[bar], progress: percent }).catch(() => {})
  if (!ICON_PER_WINDOW) await window.setBadgeCount(badge || undefined).catch(() => {})
}

/** The Dock icon bounces once, the taskbar button flashes; nothing while the app has the focus, or in the browser. */
export async function requestAttention(): Promise<void> {
  if (isDesktop)
    await getCurrentWindow()
      .requestUserAttention(UserAttentionType.Informational)
      .catch(() => {})
}
