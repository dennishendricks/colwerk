// The modals of the window in one record: menu, shortcuts, tours and buttons open them here, `closeAll` closes all
import type { WritableComputedRef } from 'vue'

// Modals of the main window that are only open or closed, by name.
const dialogs = reactive({
  connection: false,
  connectionImport: false,
  connectionExport: false,
  settingsExport: false,
  settingsImport: false,
  shortcuts: false,
  about: false,
  settings: false,
  quickOpen: false,
  sessions: false,
  compare: false,
  history: false,
  snippets: false,
  audit: false,
  urlPrompt: false,
})

// Modals whose state is data (defineDialog), each with a function that closes it if open.
const closers = new Set<() => void>()

/**
 * Records a modal whose state is data, open while `isOpen`; `close` clears it (as cancelling the modal does). Recorded
 * while the calling component is mounted. Returns the open state for `v-model:open`.
 */
export function defineDialog(isOpen: () => boolean, close: () => void): WritableComputedRef<boolean> {
  const closer = () => isOpen() && close()
  closers.add(closer)
  onScopeDispose(() => closers.delete(closer))
  return computed({
    get: isOpen,
    set: (open) => {
      if (!open) close()
    },
  })
}

export function useDialogs() {
  return {
    /** The open state of the named modals; set one to open or close it. */
    dialogs,
    /** Closes every modal, the named ones and those of defineDialog (the tours' `close-dialogs`). */
    closeAll() {
      for (const name of Object.keys(dialogs) as (keyof typeof dialogs)[]) dialogs[name] = false
      for (const close of closers) close()
    },
  }
}
