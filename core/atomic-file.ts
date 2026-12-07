// Files of the data directory written atomically (temporary file renamed over them, mode 0600), one access at a time
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

/** A queue: each call runs after the previous one has settled, so a read-modify-write is not interleaved. */
export function serializer(): <T>(fn: () => Promise<T>) => Promise<T> {
  let queue: Promise<unknown> = Promise.resolve()
  return (fn) => {
    const run = queue.then(fn)
    queue = run.catch(() => {})
    return run
  }
}

/** Writes `text` to a temporary file next to `file` and renames it over `file`; the temporary file is removed on errors. */
export async function writeAtomic(file: string, text: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  const tmp = `${file}.${crypto.randomUUID()}.tmp`
  try {
    await writeFile(tmp, text, { mode: 0o600 })
    await rename(tmp, file)
  } catch (e) {
    await rm(tmp, { force: true })
    throw e
  }
}
