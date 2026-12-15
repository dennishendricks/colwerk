// Files of the data directory written atomically (temporary file renamed over them, mode 0600), one access at a time
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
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

/**
 * The JSON in `file`, undefined if there is none. A file that does not parse, or whose content `valid` refuses, is
 * moved aside to `<file>.corrupt-<time>` and counts as missing: kept for the user, but no longer in the way of a new one.
 */
export async function readJsonFile<T>(file: string, valid: (value: unknown) => value is T): Promise<T | undefined> {
  let text: string
  try {
    text = await readFile(file, 'utf8')
  } catch (e) {
    if ((e as { code?: string }).code === 'ENOENT') return undefined
    throw e
  }
  try {
    const value: unknown = JSON.parse(text)
    if (valid(value)) return value
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e
  }
  const aside = `${file}.corrupt-${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomUUID().slice(0, 8)}`
  await rename(file, aside)
  console.warn(`${file} could not be read and was moved to ${aside}`)
  return undefined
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
