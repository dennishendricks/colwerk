// Window-wide keys that defineShortcuts cannot match: zooming (⌘+ / ⌘- / ⌘0) and switching tabs (⇧⌘[ / ⇧⌘]);

// Returns the zoomed font size, which the caller applies to the page.
export function useWindowKeys() {
  const { cycleTab } = useTabs()
  // ⇧⌘[ / ⇧⌘] by physical key, like macOS menus: with shift (and on other layouts) the characters differ,
  // which defineShortcuts matches on.
  const { macOS } = useKbd()
  const { size, zoomIn, zoomOut, resetZoom } = useZoom()
  function onKeydown(e: KeyboardEvent) {
    // Outside text fields, WebKit (the desktop app on macOS) goes back in history on Backspace: to the blank splash
    // page the window started with.
    const target = e.target as HTMLElement
    const editable =
      target.isContentEditable || target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
    if (e.key === 'Backspace' && !editable) return e.preventDefault()
    // By character, since + and = sit on different keys per layout; ⌘= is zooming in without shift.
    const zoom = { '+': zoomIn, '=': zoomIn, '-': zoomOut, '0': resetZoom }[e.key]
    if (zoom && !e.altKey && (macOS.value ? e.metaKey : e.ctrlKey)) {
      e.preventDefault()
      return zoom()
    }
    const step = e.code === 'BracketLeft' ? -1 : e.code === 'BracketRight' ? 1 : 0
    // With ⌥ they fold and unfold all blocks in the editor (SqlEditor.vue).
    if (!step || !e.shiftKey || e.altKey || !(macOS.value ? e.metaKey : e.ctrlKey)) return
    e.preventDefault()
    cycleTab(step)
  }
  onMounted(() => window.addEventListener('keydown', onKeydown))
  onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
  return { size }
}
