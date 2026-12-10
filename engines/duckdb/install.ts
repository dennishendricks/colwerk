// Server only: DuckDB's native library. Packaged builds embed it and the launcher unpacks it at the first start of a
// build (launcher/native.ts); without the launcher (running from source) it comes from node_modules.
import { AppError } from '../../core/types/index.ts'

/**
 * The launcher offers this hook through globalThis, because the bundled server does not share module instances with
 * it.
 */
interface DuckdbHook {
  installed(): Promise<boolean>
  install(): Promise<void>
}

const duckdbHook = () => (globalThis as { colwerkDuckdb?: DuckdbHook }).colwerkDuckdb

let installing: Promise<void> | undefined

/** Whether the library is in place (always when running from source). */
export const duckdbInstalled = async () => (await duckdbHook()?.installed()) ?? true

/** Waits until DuckDB's native library is in place, unpacking it if needed. Call before importing the driver. */
export function installDuckdb(): Promise<void> {
  const hook = duckdbHook()
  if (!hook) return Promise.resolve()
  installing ??= hook
    .installed()
    .then(async (installed) => {
      if (!installed) await hook.install()
    })
    .catch((e) => {
      throw new AppError('driverUnpackFailed', `Unpacking the DuckDB driver failed: ${(e as Error).message}`, {
        params: { detail: (e as Error).message },
      })
    })
    .finally(() => (installing = undefined))
  return installing
}
