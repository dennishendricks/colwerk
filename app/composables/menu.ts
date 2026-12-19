// Native application menu of the desktop app and the actions behind its items
import { ask } from '@tauri-apps/plugin-dialog'
import { exit } from '@tauri-apps/plugin-process'
import type { ApplicationMenuItem } from '~/utils/application-menu'
import { flushWorkspace } from './tabs'

/**
 * Before the desktop app quits (menu, closing the main window): asks while transactions are open or exports or
 * imports run in any window (the server knows them all), then saves the workspace. False: the user stays.
 */
export async function confirmQuit(): Promise<boolean> {
  const { t } = useNuxtApp().$i18n
  const activity = await api('/api/activity').catch(() => undefined)
  const transfers = (activity?.exports ?? 0) + (activity?.imports ?? 0)
  const lines = [
    activity?.transactions && t('app.quitTransactions', {}, activity.transactions),
    transfers && t('app.quitTransfers', {}, transfers),
  ].filter(Boolean)
  if (
    lines.length &&
    !(await ask(lines.join('\n'), {
      title: t('app.quitTitle'),
      kind: 'warning',
      okLabel: t('menu.quit'),
      cancelLabel: t('common.cancel'),
    }))
  )
    return false
  await flushWorkspace()
  return true
}

/** Actions of the menu that open or toggle parts of the page owned by the caller. */
interface MenuViewActions {
  openMcp: () => void
  openConnection: () => void
  toggleSidebar: () => void
}

// Native application menu (desktop app). On macOS the page sees each key first: a shortcut it handles calls
// preventDefault, which keeps the menu item with the same accelerator from firing as well. On Windows and Linux
// the menu takes its accelerators before the page; both run the same handler. ⌘↵ and ⇧⌘[ / ⇧⌘] stay with the
// page, which treats them differently depending on the focus. ⌘+ (zoom in) is only handled by the page: menu
// accelerators name a physical key, and there is no key for +, so the menu shows ⌘=.
// The platform's own items (roles) are only used on macOS, where Tauri implements all of them.
export function useApplicationMenu(view: MenuViewActions) {
  const { activeConnection, activeConnectionId, activeDatabase, driverOf } = useConnections()
  const { canToggle, togglingConnection, toggleConnection } = useConnectionToggle()
  const { tabs, activeTabId, activeTab, addTab, duplicateTab, requestClose, selectTab, cycleTab, openFile, saveFile } =
    useTabs()
  const { t, locale, locales, setLocale } = useI18n()
  const chosenLocale = useChosenLocale()
  const colorMode = useColorMode()
  const { macOS } = useKbd()
  const { zoomIn, zoomOut, resetZoom } = useZoom()
  const { openImport } = useImport()
  const { pickAndQuery } = useDataFiles()
  const { tours, groups: tourGroups, start: startTour } = useTours()
  const { dialogs } = useDialogs()
  const { settings } = useSettings()

  // Also the commands of the command palette (QuickOpen.vue), in the browser too.
  const menu = computed((): ApplicationMenuItem[] => {
    const tab = activeTab.value
    const run = tab && runOf(tab)
    const busy = !!run && (run.running || !!run.exporting)
    const shown = run?.result?.resultSets[run.resultIndex]
    const item = (label: string, id: string, enabled = true, accelerator?: string): ApplicationMenuItem => ({
      label,
      id,
      enabled,
      accelerator,
    })
    const check = (label: string, id: string, checked: boolean): ApplicationMenuItem => ({ label, id, checked })
    const submenu = (label: string, items: ApplicationMenuItem[]): ApplicationMenuItem => ({ label, items })
    const roles = (...roles: (Extract<ApplicationMenuItem, { role: string }>['role'] | 'separator')[]) =>
      macOS.value ? roles.map((role) => (role === 'separator' ? role : { role })) : []
    return [
      // macOS replaces the label of the first menu with the app name.
      submenu('Colwerk', [
        // On Windows and Linux in the Help menu.
        ...(macOS.value ? [item(t('menu.about'), 'about'), 'separator' as const] : []),
        item(t('menu.settings'), 'settings'),
        'separator',
        item(t('menu.setupMcp'), 'mcp'),
        item(t('menu.mcpAudit'), 'mcp-audit'),
        item(t('menu.checkUpdates'), 'update'),
        ...(canAutoUpdate ? [check(t('menu.autoUpdate'), 'auto-update', settings.value.updates.automatic)] : []),
        'separator',
        // Not the role on macOS, which quits without asking (confirmQuit).
        item(t('menu.quit'), 'quit', true, macOS.value ? 'CmdOrCtrl+Q' : undefined),
      ]),
      submenu(t('menu.file'), [
        item(t('menu.newTab'), 'new-tab', true, 'CmdOrCtrl+T'),
        item(t('menu.duplicateTab'), 'duplicate-tab', !!tab, 'CmdOrCtrl+Shift+D'),
        'separator',
        item(t('menu.open'), 'open', true, 'CmdOrCtrl+O'),
        item(t('menu.queryFile'), 'query-file'),
        item(t('menu.queryUrl'), 'query-url'),
        item(t('menu.save'), 'save', !!tab, 'CmdOrCtrl+S'),
        item(t('menu.saveAs'), 'save-as', !!tab, 'CmdOrCtrl+Shift+S'),
        'separator',
        item(t('menu.newConnection'), 'new-connection'),
        item(t('menu.importConnections'), 'import-connections'),
        item(t('menu.exportConnections'), 'export-connections'),
        item(t('menu.importSettings'), 'import-settings'),
        item(t('menu.exportSettings'), 'export-settings'),
        item(
          activeConnection.value?.disconnected ? t('menu.connect') : t('menu.disconnect'),
          'toggle-connection',
          canToggle.value && !togglingConnection.value,
        ),
        'separator',
        item(t('menu.exportResult'), 'export', !!run && !run.error && !!shown?.columns.length && !busy),
        item(t('menu.importData'), 'import-data'),
        'separator',
        item(t('menu.closeTab'), 'close-tab', !!tab, 'CmdOrCtrl+W'),
      ]),
      submenu(t('menu.edit'), [
        ...roles('Undo', 'Redo', 'separator', 'Cut', 'Copy', 'Paste', 'SelectAll', 'separator'),
        item(t('menu.format'), 'format', !!tab?.sql.trim(), 'CmdOrCtrl+Shift+F'),
      ]),
      submenu(t('menu.query'), [
        item(t('menu.run'), 'run', !!tab?.connectionId && !run?.exporting),
        item(t('menu.explain'), 'explain', !!tab?.connectionId && !busy, 'CmdOrCtrl+E'),
        item(
          t('menu.cancel'),
          'cancel',
          busy && run?.exporting !== 'cancelled' && !!driverOf(tab?.connectionId)?.capabilities.supportsCancel,
        ),
        'separator',
        // A failed transaction can only be rolled back.
        item('Commit', 'commit', run?.transaction === 'open' && !busy),
        item('Rollback', 'rollback', !!run?.transaction && !busy),
        'separator',
        item(t('menu.history'), 'history'),
        item(t('menu.snippets'), 'snippets'),
        item(t('menu.saveSnippet'), 'save-snippet', !!tab?.sql.trim()),
      ]),
      submenu(t('menu.view'), [
        item(t('menu.sidebar'), 'sidebar', true, 'CmdOrCtrl+B'),
        item(t('menu.quickOpen'), 'quick-open', true, 'CmdOrCtrl+P'),
        ...roles('Fullscreen'),
        'separator',
        item(t('menu.zoomIn'), 'zoom-in', true, 'CmdOrCtrl+='),
        item(t('menu.zoomOut'), 'zoom-out', true, 'CmdOrCtrl+-'),
        item(t('menu.actualSize'), 'actual-size', true, 'CmdOrCtrl+0'),
        'separator',
        check(t('menu.designSystem'), 'design-system', colorMode.preference === 'system'),
        check(t('menu.designLight'), 'design-light', colorMode.preference === 'light'),
        check(t('menu.designDark'), 'design-dark', colorMode.preference === 'dark'),
        'separator',
        // Each language under its own name, so it can be found in a language one cannot read.
        ...locales.value.map((l) => check(l.name!, `locale-${l.code}`, l.code === locale.value)),
      ]),
      submenu(t('menu.window'), [
        ...roles('Minimize', 'separator'),
        item(t('menu.previousTab'), 'previous-tab', tabs.value.length > 1),
        item(t('menu.nextTab'), 'next-tab', tabs.value.length > 1),
        'separator',
        ...tabs.value
          .slice(0, 9)
          .map((t, i) => item(t.title, `tab-${i + 1}`, t.id !== activeTabId.value, `CmdOrCtrl+${i + 1}`)),
      ]),
      submenu(t('menu.help'), [
        item(t('menu.docs'), 'docs'),
        item(t('menu.shortcuts'), 'shortcuts'),
        submenu(
          t('tours.menu'),
          tourGroups.value.map(({ category, tours }) =>
            submenu(
              t(`tours.categories.${category}`),
              tours.map((tour) => item(t(`tours.${tour.id}.title`), `tour-${tour.id}`)),
            ),
          ),
        ),
        item(t('menu.releaseNotes'), 'release-notes'),
        'separator',
        item(t('menu.privacy'), 'privacy'),
        item(t('menu.exportDiagnostics'), 'diagnostics'),
        ...(macOS.value ? [] : ['separator' as const, item(t('menu.about'), 'about')]),
      ]),
    ]
  })
  watchEffect(() => isDesktop && setApplicationMenu(menu.value))

  defineMenuHandlers({
    mcp: view.openMcp,
    'mcp-audit': () => (dialogs.audit = true),
    update: () => checkForUpdate(true),
    'auto-update': () => setAutomaticUpdates(!settings.value.updates.automatic),
    quit: async () => (await confirmQuit()) && exit(),
    privacy: () => openUrl(privacyUrl),
    docs: () => openUrl(docsUrl),
    'release-notes': () => openUrl(changelogUrl),
    diagnostics: exportDiagnostics,
    'new-tab': () => addTab(activeConnectionId.value, activeDatabase.value),
    'duplicate-tab': () => duplicateTab(activeTab.value),
    open: () => openFile(activeConnectionId.value, activeDatabase.value),
    'query-file': () => pickAndQuery(),
    'query-url': () => (dialogs.urlPrompt = true),
    save: () => saveFile(activeTab.value),
    'save-as': () => saveFile(activeTab.value, true),
    'new-connection': view.openConnection,
    'import-connections': () => (dialogs.connectionImport = true),
    'export-connections': () => (dialogs.connectionExport = true),
    'import-settings': () => (dialogs.settingsImport = true),
    'export-settings': () => (dialogs.settingsExport = true),
    'toggle-connection': () => toggleConnection(),
    'close-tab': () => requestClose(activeTab.value),
    'import-data': () =>
      openImport({ target: { connectionId: activeConnectionId.value, database: activeDatabase.value } }),
    history: () => (dialogs.history = true),
    snippets: () => (dialogs.snippets = true),
    sidebar: view.toggleSidebar,
    'quick-open': () => (dialogs.quickOpen = true),
    'zoom-in': zoomIn,
    'zoom-out': zoomOut,
    'actual-size': resetZoom,
    'design-system': () => (colorMode.preference = 'system'),
    'design-light': () => (colorMode.preference = 'light'),
    'design-dark': () => (colorMode.preference = 'dark'),
    ...Object.fromEntries(
      locales.value.map((l) => [
        `locale-${l.code}`,
        () => {
          chosenLocale.value = l.code
          return setLocale(l.code)
        },
      ]),
    ),
    'previous-tab': () => cycleTab(-1),
    'next-tab': () => cycleTab(1),
    ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`tab-${i + 1}`, () => selectTab(i)])),
    shortcuts: () => (dialogs.shortcuts = true),
    about: () => (dialogs.about = true),
    settings: () => (dialogs.settings = true),
  })
  // The tours are loaded after the menu is first built.
  defineMenuHandlers(() => Object.fromEntries(tours.value.map((tour) => [`tour-${tour.id}`, () => startTour(tour)])))
  return { menu }
}
