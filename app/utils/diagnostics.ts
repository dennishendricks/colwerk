// Exports diagnostics of the desktop app (version, system, logs) to a file for a bug report
import { invoke } from '@tauri-apps/api/core'

/**
 * Desktop app only (Help menu): the shell asks where to save and writes version, system, sidecar state and its
 * log files there (`export_diagnostics` in src-tauri/src/logs.rs), for attaching to a bug report.
 */
export async function exportDiagnostics() {
  const toast = useToast()
  const { t } = useNuxtApp().$i18n
  try {
    // The shell asks for the path itself, so the page cannot name a file to write.
    const path = await invoke<string | null>('export_diagnostics', { title: t('diagnostics.title') })
    if (!path) return
    toast.add({ title: t('diagnostics.saved'), description: path, color: 'success', icon: 'i-lucide-check' })
  } catch (e) {
    toast.add({
      title: t('diagnostics.failed'),
      description: errorMessage(e),
      color: 'error',
      icon: 'i-lucide-circle-alert',
    })
  }
}
