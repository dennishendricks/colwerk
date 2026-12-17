// Colwerk's web pages and opening a URL in the browser, also from the desktop app
import { openUrl as openExternal } from '@tauri-apps/plugin-opener'
import { isDesktop } from './desktop'

export const websiteUrl = 'https://colwerk.app/'
export const privacyUrl = 'https://colwerk.app/privacy/'
export const changelogUrl = 'https://colwerk.app/changelog/'
export const docsUrl = 'https://colwerk.app/docs/start/'

/** In the desktop app the default browser opens the URL (only Colwerk's own pages, see src-tauri/capabilities). */
export function openUrl(url: string) {
  if (isDesktop) openExternal(url)
  else window.open(url, '_blank')
}

/** macOS refused the desktop app access to a file (denied in its privacy prompt, which macOS does not show again). */
export function isMacFileAccessDenied(error: string | undefined): boolean {
  return isDesktop && navigator.userAgent.includes('Mac') && !!error?.includes('Operation not permitted')
}

/** Opens Privacy & Security → Files and Folders in the macOS System Settings, where the access can be granted. */
export function openMacFileAccessSettings() {
  openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders')
}
