// Editor tabs, each with its own server-side session: add, close, files, moving between windows and restoring
import type { Ref } from 'vue'
import type { ParamType } from '#core'
import { invoke } from '@tauri-apps/api/core'
import { emitTo } from '@tauri-apps/api/event'
import { getAllWindows, getCurrentWindow } from '@tauri-apps/api/window'
import { dropRun, runOf, type TabRun } from './tab-run'

// Editor tabs: each tab owns a dedicated server-side session (keyed by tab id).

/**
 * A tab as saved in the workspace: the editor content and its settings. What it runs is in its run state (`runOf`,
 * composables/tab-run.ts), which is never saved.
 */
export interface QueryTab {
  id: string
  title: string
  connectionId?: string
  /** Database of the connection the tab runs in; undefined = the connection's default. */
  database?: string
  sql: string
  /** File the query was opened from or last saved to. */
  path?: string
  rowLimit: number
  /** Seconds after which the server cancels the statement. */
  timeout: number
  /** Last values entered for the query's `${name}` variables. */
  variables?: Record<string, string>
  /** Variables bound as parameters of this type; the others are inserted as SQL text. */
  variableTypes?: Record<string, ParamType>
  /** Opened by an MCP client (tool open-query) and not run yet: marked, and a write asks before it runs. */
  mcp?: boolean
}

const tabs: Ref<QueryTab[]> = ref([])
const activeTabId = ref<string>()
const activeTab = computed(() => tabs.value.find((t) => t.id === activeTabId.value))
// Tabs that wait for confirmation because they still contain a query or an open transaction.
const closing = ref<string[]>([])
const closingTabs = computed(() => tabs.value.filter((t) => closing.value.includes(t.id)))
let tabCounter = 0

/**
 * Split view: two tabs side by side (`horizontal`) or one above the other (`vertical`), each in its own pane with its
 * own session and result. The active tab is the one of the focused pane; selecting another tab shows it there.
 */
export interface SplitView {
  tabIds: [string, string]
  direction: 'horizontal' | 'vertical'
}
const split = ref<SplitView>()
/** The tabs on screen: those of the split view, otherwise the active one. */
const shownTabIds = computed(() => split.value?.tabIds ?? (activeTabId.value ? [activeTabId.value] : []))
/** A tab dragged from the tab bar, and the pane (0 or 1) it is over. */
const tabDrag = ref<{ id: string; pane?: 0 | 1 }>()

// A tab selected in the tab bar replaces the tab of the focused pane.
watch(activeTabId, (id, old) => {
  const view = split.value
  if (!view || !id || view.tabIds.includes(id)) return
  const pane = view.tabIds.indexOf(old!)
  if (pane === -1) split.value = undefined
  else view.tabIds[pane] = id
})

// The open tabs are saved on the server per window, as they are (their run state is not part of them).
interface SavedWorkspace {
  tabs: QueryTab[]
  activeTabId?: string
  split?: SplitView
}
/** A tab handed back to the main window when its window closes, with its transaction still open on the server. */
export type ReturnedTab = QueryTab & Pick<TabRun, 'transaction'>
const returned = (tab: QueryTab): ReturnedTab => ({ ...tab, transaction: runOf(tab).transaction })

const saveWorkspace = (window: string, workspace: SavedWorkspace) =>
  api('/api/workspace', { method: 'POST', body: { window, ...workspace } })

const workspaceBody = () =>
  JSON.stringify({ window: windowLabel, tabs: tabs.value, activeTabId: activeTabId.value, split: split.value })
let saveTimer: ReturnType<typeof setTimeout> | undefined
// A change waits for the timer to save it.
let pendingSave = false
// Reported once until a save succeeds again, not on every change.
let saveFailed = false
// Serialized only when the timer saves, not on every keystroke.
watch(
  [tabs, activeTabId, split],
  () => {
    clearTimeout(saveTimer)
    pendingSave = true
    saveTimer = setTimeout(() => {
      pendingSave = false
      return api('/api/workspace', { method: 'POST', body: workspaceBody() }).then(
        () => (saveFailed = false),
        (e) => {
          if (saveFailed) return
          saveFailed = true
          toastError(useNuxtApp().$i18n.t('app.workspaceSaveFailed'), e)
        },
      )
    }, 300)
  },
  { deep: true },
)

/**
 * Saves a pending change of the workspace at once, as the page goes away (reload, browser tab closed, quit): a tab
 * added just before is found again with its session. `keepalive` lets the request outlive the page.
 */
export function flushWorkspace(): Promise<void> {
  if (!pendingSave) return Promise.resolve()
  clearTimeout(saveTimer)
  pendingSave = false
  const body = workspaceBody()
  return fetch('/api/workspace', {
    method: 'POST',
    keepalive: true,
    headers: { 'content-type': 'application/json', 'x-colwerk-token': sessionToken.value ?? '' },
    body,
  }).then(
    () => {},
    () => {},
  )
}
window.addEventListener('pagehide', () => flushWorkspace())

/** Whether a tab of the connection has a transaction open. */
export const hasOpenTransaction = (connectionId: string) =>
  tabs.value.some((t) => t.connectionId === connectionId && runOf(t).transaction)

/** After disconnecting: the server rolled back the transactions of the connection's tabs. */
export function forgetTransactions(connectionId: string) {
  for (const tab of tabs.value) {
    if (tab.connectionId === connectionId) runOf(tab).transaction = undefined
  }
}

/** File name without directory and `.sql`/`.sqlplan` extension, used as tab title. */
const fileTitle = (path: string) =>
  path
    .split(/[\\/]/)
    .pop()!
    .replace(/\.(sql|sqlplan)$/i, '')

export function useTabs() {
  const { t } = useNuxtApp().$i18n
  const toast = useToast()

  async function restoreTabs() {
    // The server keeps the tabs as they were saved.
    const { windows } = (await api('/api/workspace')) as { windows: Record<string, SavedWorkspace> }
    const own = windows[windowLabel] ?? { tabs: [] }
    tabs.value = own.tabs
    activeTabId.value = tabs.value.some((t) => t.id === own.activeTabId) ? own.activeTabId : tabs.value[0]?.id
    const ids = own.split?.tabIds
    split.value =
      ids &&
      ids[0] !== ids[1] &&
      ids.includes(activeTabId.value!) &&
      ids.every((id) => tabs.value.some((t) => t.id === id))
        ? own.split
        : undefined
    // The main window opens the other windows of the last run again.
    if (isDesktop && windowLabel === 'main') {
      for (const label of Object.keys(windows).filter((l) => l !== 'main'))
        invoke('open_window', { label }).catch((e) => toastError(t('app.openFailed'), e))
    }
    // Only titles in the current language count; those of another language may repeat a number.
    const untitled = new RegExp(`^${t('tabs.untitled', { n: '(\\d+)' })}$`)
    tabCounter = Math.max(0, ...tabs.value.map((tab) => Number(tab.title.match(untitled)?.[1] ?? 0)))
  }

  function addTab(connectionId?: string, database?: string) {
    const { editor } = useSettings().settings.value
    const tab: QueryTab = {
      id: crypto.randomUUID(),
      title: t('tabs.untitled', { n: ++tabCounter }),
      connectionId,
      database,
      sql: '',
      rowLimit: editor.rowLimit,
      timeout: editor.timeout,
    }
    tabs.value.push(tab)
    activeTabId.value = tab.id
    // The reactive proxy, not `tab`: changes made through the raw object would not update the UI.
    return tabs.value.at(-1)!
  }

  function duplicateTab(tab?: QueryTab) {
    if (!tab) return
    const copy = addTab(tab.connectionId, tab.database)
    Object.assign(copy, {
      title: t('app.copySuffix', { title: tab.title }),
      sql: tab.sql,
      rowLimit: tab.rowLimit,
      timeout: tab.timeout,
      variables: tab.variables && { ...tab.variables },
      variableTypes: tab.variableTypes && { ...tab.variableTypes },
    })
  }

  /** Removes the tab from the window; its session on the server stays. */
  function removeTab(id: string) {
    const index = tabs.value.findIndex((t) => t.id === id)
    if (index === -1) return false
    tabs.value.splice(index, 1)
    dropRun(id)
    // The other pane's tab stays, alone.
    if (split.value?.tabIds.includes(id)) {
      const other = split.value.tabIds.find((x) => x !== id)
      split.value = undefined
      if (activeTabId.value === id) activeTabId.value = other
    }
    if (activeTabId.value === id) activeTabId.value = tabs.value[Math.max(0, index - 1)]?.id
    return true
  }

  async function closeTab(id: string) {
    if (!removeTab(id)) return
    await api(`/api/tabs/${id}`, { method: 'DELETE' }).catch(() => {})
    // A window the tabs were moved to closes with its last tab.
    if (!tabs.value.length && windowLabel !== 'main') await getCurrentWindow().close()
  }

  /**
   * Moves the tab to a new window (desktop app): saved as that window's only tab, which the window restores. Not
   * while it runs, as the result would be lost, or has a transaction open, which only the window's tabs know about.
   */
  const canMove = (tab: QueryTab) => {
    const run = runOf(tab)
    return tabs.value.length > 1 && !run.running && !run.exporting && !run.transaction
  }

  async function moveToNewWindow(tab: QueryTab) {
    const open = new Set((await getAllWindows()).map((w) => w.label))
    let n = 2
    while (open.has(`window-${n}`)) n++
    const label = `window-${n}`
    try {
      await saveWorkspace(label, { tabs: [tab], activeTabId: tab.id })
      await invoke('open_window', { label })
    } catch (e) {
      saveWorkspace(label, { tabs: [] }).catch(() => {})
      toastError(t('app.moveFailed'), e)
      return
    }
    removeTab(tab.id)
  }

  /**
   * Moves the tab back to the main window (windows other than `main`), with its transaction; not while it runs, as
   * the result would be lost. The window closes with its last tab.
   */
  const canReturn = (tab: QueryTab) => !runOf(tab).running && !runOf(tab).exporting

  async function moveToMainWindow(tab: QueryTab) {
    try {
      await emitTo('main', 'tabs-returned', [returned(tab)])
    } catch (e) {
      toastError(t('app.moveFailed'), e)
      return
    }
    removeTab(tab.id)
    if (!tabs.value.length) await getCurrentWindow().close()
  }

  /** As a window other than `main` closes: hands its tabs to the main window, so no query is lost. */
  async function returnTabs() {
    clearTimeout(saveTimer)
    pendingSave = false
    if (tabs.value.length) await emitTo('main', 'tabs-returned', tabs.value.map(returned))
    await saveWorkspace(windowLabel, { tabs: [] }).catch(() => {})
  }

  /** Main window: takes tabs moved back from another window (`moveToMainWindow`, `returnTabs`). */
  function takeTabs(taken: ReturnedTab[]) {
    for (const { transaction, ...tab } of taken) {
      runOf(tab).transaction = transaction
      tabs.value.push(tab)
    }
    activeTabId.value = taken.at(-1)?.id ?? activeTabId.value
  }

  function needsConfirm(tab: QueryTab) {
    return !!(tab.sql.trim() || runOf(tab).transaction)
  }

  /** Closes the tab, or asks first (`closing`) while it still contains a query or an open transaction. */
  function requestClose(tab?: QueryTab) {
    if (!tab) return
    if (needsConfirm(tab)) closing.value = [tab.id]
    else closeTab(tab.id)
  }

  /** Closes the tabs with the given ids and makes `keep` active; asks once (`closing`) for those with a query or transaction. */
  function requestCloseMany(ids: string[], keep: QueryTab) {
    const affected = tabs.value.filter((t) => ids.includes(t.id))
    if (!affected.length) return
    if (affected.some((t) => t.id === activeTabId.value)) activeTabId.value = keep.id
    closing.value = affected.filter(needsConfirm).map((t) => t.id)
    for (const tab of affected) if (!needsConfirm(tab)) closeTab(tab.id)
  }

  function confirmClose() {
    const ids = closing.value
    closing.value = []
    for (const id of ids) closeTab(id)
  }

  function selectTab(index: number) {
    const tab = tabs.value[index]
    if (tab) activeTabId.value = tab.id
  }

  /**
   * Shows the tab in a pane of the split view (0: left or top, 1: right or bottom) and focuses it; without a split
   * view, the active tab takes the other pane. A tab shown in the other pane changes places with this one.
   */
  function showInPane(tab: QueryTab, pane: 0 | 1) {
    const active = activeTabId.value
    const view = split.value
    if (view) {
      const other = view.tabIds[1 - pane]!
      if (other === tab.id) view.tabIds[1 - pane] = view.tabIds[pane]
      view.tabIds[pane] = tab.id
    } else {
      if (!active || active === tab.id) return
      split.value = { tabIds: pane ? [active, tab.id] : [tab.id, active], direction: 'horizontal' }
    }
    activeTabId.value = tab.id
  }

  /** Shows the tab in the pane the focus is not in, which a split view without one adds. */
  function openInSplit(tab: QueryTab) {
    showInPane(tab, split.value?.tabIds[1] === activeTabId.value ? 0 : 1)
  }

  const closeSplit = () => (split.value = undefined)

  function toggleSplitDirection() {
    if (split.value) split.value.direction = split.value.direction === 'horizontal' ? 'vertical' : 'horizontal'
  }

  // Wraps around at both ends.
  function cycleTab(step: number) {
    const index = tabs.value.findIndex((t) => t.id === activeTabId.value)
    const tab = tabs.value[(index + step + tabs.value.length) % tabs.value.length]
    if (tab) activeTabId.value = tab.id
  }

  /**
   * Opens a query file in a new tab (or switches to the tab that already has it): `path` (a file opened from the
   * system), otherwise one asked for in a native dialog. A .sqlplan file opens as a plan in a new tab whose SQL is
   * the plan's statements; it has no `path`, so saving cannot overwrite the plan file.
   */
  async function openFile(connectionId?: string, database?: string, path?: string) {
    try {
      path ??= (await fileDialog('open', t('dialog.open'))) ?? undefined
      if (!path) return
      const { sql } = await api('/api/files/read', { method: 'POST', body: { path } })
      if (/\.sqlplan$/i.test(path)) {
        const statements = parseShowplan(sql)
        const tab = addTab(connectionId, database)
        Object.assign(tab, { title: fileTitle(path), sql: statements.map((s) => s.text).join('\n\n') })
        runOf(tab).plan = {
          text: sql,
          durationMs: 0,
          executedAt: Date.now(),
          format: 'showplan',
          file: path.split(/[\\/]/).pop(),
        }
        return
      }
      const existing = tabs.value.find((t) => t.path === path)
      if (existing) {
        activeTabId.value = existing.id
        return
      }
      const tab = addTab(connectionId, database)
      Object.assign(tab, { title: fileTitle(path), sql, path })
    } catch (e) {
      toastError(t('app.openFailed'), e)
    }
  }

  // Tabs being saved: a second save while the first one's dialog or write is pending is ignored.
  const savingFiles = new Set<string>()

  /** Writes the editor content to the tab's file; asks for the file first when the tab has none or `saveAs` is set. */
  async function saveFile(tab?: QueryTab, saveAs = false) {
    if (!tab || savingFiles.has(tab.id)) return
    savingFiles.add(tab.id)
    try {
      const path = !saveAs && tab.path ? tab.path : await fileDialog('save', t('dialog.save'), `${tab.title}.sql`)
      if (!path) return
      await api('/api/files/write', { method: 'POST', body: { path, sql: tab.sql } })
      tab.path = path
      tab.title = fileTitle(path)
      toast.add({ title: t('common.saved'), description: path, color: 'success', icon: 'i-lucide-check' })
    } catch (e) {
      toastError(t('app.saveFailed'), e)
    } finally {
      savingFiles.delete(tab.id)
    }
  }

  return {
    tabs,
    activeTabId,
    activeTab,
    split,
    shownTabIds,
    tabDrag,
    showInPane,
    openInSplit,
    closeSplit,
    toggleSplitDirection,
    closing,
    closingTabs,
    restoreTabs,
    addTab,
    duplicateTab,
    closeTab,
    canMove,
    moveToNewWindow,
    canReturn,
    moveToMainWindow,
    returnTabs,
    takeTabs,
    requestClose,
    requestCloseMany,
    confirmClose,
    selectTab,
    cycleTab,
    openFile,
    saveFile,
  }
}
