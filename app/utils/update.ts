// Update check: the desktop app downloads a newer release in the background and installs it at the next start
// (setting `updates.automatic`), or installs it on demand; otherwise the release page is offered
import { invoke } from '@tauri-apps/api/core'
import { relaunch } from '@tauri-apps/plugin-process'
import { check, type Update } from '@tauri-apps/plugin-updater'

/** The desktop app updates itself on macOS and Windows; on Linux (.deb) the release page is offered. */
export const canAutoUpdate = isDesktop && !navigator.userAgent.includes('Linux')

/**
 * Looks for a newer version. The desktop app updates itself (tauri-plugin-updater: `latest.json` of the latest
 * published GitHub release, signed packages): with automatic updates in the background for the next start
 * (src-tauri/src/update.rs), otherwise on demand. Where that is not possible (in the browser, a package without auto
 * update such as the .deb, no `latest.json`, a failed check or installation) the release page is offered instead
 * (`offerReleasePage`). With `manual` (from the application menu) an up-to-date version or a failed check is
 * reported as well.
 */
export async function checkForUpdate(manual = false) {
  if (isDesktop) {
    try {
      const update = await check()
      if (!update) {
        if (manual) upToDate()
      } else if (!(await downloadInBackground(update))) offerInstall(update)
      return
    } catch (e) {
      console.warn('Update check:', e)
    }
  }
  await offerReleasePage(manual)
}

/** Turns automatic updates on or off; off deletes a download that waits for the next start. */
export async function setAutomaticUpdates(automatic: boolean) {
  await useSettings().save({ updates: { automatic } })
  if (!automatic) await invoke('discard_update')
}

/**
 * With automatic updates: downloads the update for the next start (a version downloaded before is not downloaded
 * again) and says so. False where it is to be installed on demand: automatic updates off, no write access to the app
 * (macOS) or a failed download.
 */
async function downloadInBackground(update: Update) {
  const { settings, ready } = useSettings()
  if (!canAutoUpdate) return false
  try {
    await ready()
    if (!settings.value.updates.automatic || !(await invoke<boolean>('download_update', { rid: update.rid }))) {
      return false
    }
  } catch (e) {
    console.warn('Update download:', e)
    return false
  }
  const { t } = useNuxtApp().$i18n
  useToast().add({
    id: 'update-ready',
    title: t('update.ready', { version: update.version }),
    description: t('update.installed', { version: update.currentVersion }),
    icon: 'i-lucide-download',
    duration: 0,
    // On Windows the shell installs the download as it starts again.
    actions: [{ label: t('update.restart'), onClick: async () => void ((await confirmQuit()) && (await relaunch())) }],
  })
  return true
}

function upToDate() {
  const { version } = useRuntimeConfig().public
  const { t } = useNuxtApp().$i18n
  useToast().add({
    title: t('update.upToDate'),
    description: t('update.installed', { version }),
    color: 'success',
    icon: 'i-lucide-check',
  })
}

function offerInstall(update: Update) {
  const { t } = useNuxtApp().$i18n
  useToast().add({
    title: t('update.available', { version: update.version }),
    description: t('update.installed', { version: update.currentVersion }),
    icon: 'i-lucide-download',
    duration: 0,
    actions: [{ label: t('update.install'), onClick: () => install(update) }],
  })
}

/**
 * Downloads (signature checked) and installs the update, then restarts the app. On Windows the installer ends the
 * app and starts the new version; a colwerk-server.exe still running as the bridge of an MCP client is moved aside
 * (src-tauri/nsis/hooks.nsh).
 */
async function install(update: Update) {
  const toast = useToast()
  const { t } = useNuxtApp().$i18n
  toast.add({ id: 'update-install', title: t('update.installing'), icon: 'i-lucide-loader', duration: 0 })
  try {
    await update.download()
    await update.install()
    await relaunch()
  } catch (e) {
    toast.remove('update-install')
    toast.add({
      title: t('update.installFailed'),
      description: errorMessage(e),
      color: 'error',
      icon: 'i-lucide-circle-alert',
      duration: 0,
      actions: [
        {
          label: t('update.download'),
          onClick: () => openUrl(`https://github.com/${useRuntimeConfig().public.repository}/releases/latest`),
        },
      ],
    })
  }
}

/**
 * Compares the app version with the latest GitHub release of the repository from package.json and offers
 * the release page if it is newer. Offline, without a release or with a private repository the request
 * fails; that is ignored unless `manual`.
 */
async function offerReleasePage(manual: boolean) {
  const { version, repository } = useRuntimeConfig().public
  const toast = useToast()
  const { t } = useNuxtApp().$i18n
  try {
    const release = await $fetch<{ tag_name: string; html_url: string }>(
      `https://api.github.com/repos/${repository}/releases/latest`,
    )
    const latest = release.tag_name.replace(/^v/, '')
    if (latest.localeCompare(version, undefined, { numeric: true }) <= 0) {
      if (manual) upToDate()
      return
    }
    toast.add({
      title: t('update.available', { version: latest }),
      description: t('update.installed', { version }),
      icon: 'i-lucide-download',
      duration: 0,
      actions: [
        {
          label: t('update.download'),
          onClick: () => openUrl(release.html_url),
        },
      ],
    })
  } catch (e) {
    // No connection, no release or repository not public: no update hint.
    if (manual) {
      toastError(t('update.failed'), e)
    }
  }
}
