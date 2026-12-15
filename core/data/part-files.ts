// Temporary `.part` files written next to a path the user chose (exports, data compare scripts), recorded in the data directory so the next start removes those a crashed or killed Colwerk left behind
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { defaultDataDir } from './dir.ts'

const markers = () => join(defaultDataDir(), 'part-files')

/** Records the `.part` file at `path`; call the returned function once it is renamed or removed. */
export async function trackPartFile(path: string): Promise<() => Promise<void>> {
  await mkdir(markers(), { recursive: true })
  const marker = join(markers(), crypto.randomUUID())
  await writeFile(marker, path, { mode: 0o600 })
  return () => rm(marker, { force: true })
}

/**
 * Removes the `.part` files still recorded by `trackPartFile`. Only at startup: one server uses the data directory
 * (launcher/common.ts), so none of them is still being written.
 */
export async function removeLeftPartFiles(): Promise<void> {
  const names = await readdir(markers()).catch(() => [])
  for (const name of names) {
    const marker = join(markers(), name)
    const path = await readFile(marker, 'utf8').catch(() => '')
    // Never anything but a `.part` file, whatever the marker says.
    if (path.endsWith('.part')) await rm(path, { force: true }).catch(() => {})
    await rm(marker, { force: true })
  }
}
