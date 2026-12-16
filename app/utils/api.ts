// Calls to /api with the session token, error messages in the UI's language and server-sent events
import type { NitroFetchRequest, TypedInternalResponse } from 'nitropack/types'

const TOKEN_KEY = 'colwerk-token'

/** Reads the session token from `#token=…` (also in the desktop app, see src-tauri) and keeps it for reloads. */
function takeToken(): string | null {
  const match = location.hash.match(/token=([0-9a-f]+)/)
  if (match) {
    sessionStorage.setItem(TOKEN_KEY, match[1]!)
    history.replaceState(null, '', location.pathname + location.search)
  }
  return sessionStorage.getItem(TOKEN_KEY)
}

export const sessionToken = ref(takeToken())
window.addEventListener('hashchange', () => (sessionToken.value = takeToken()))

const fetcher = $fetch.create({
  onRequest({ options }) {
    options.headers.set('x-colwerk-token', sessionToken.value ?? '')
  },
}) as (url: string, options?: object) => Promise<unknown>

/** A password manager to unlock for secret references, set when the server reports it locked (UnlockModal.vue). */
export const vaultToUnlock = ref<{ provider: string; name: string; database: string; keyFile: string }>()

/** An SSH server whose host key is unknown, set when the server refuses to log in to it (HostKeyModal.vue). */
export const hostKeyToConfirm = ref<{ host: string; port: number; fingerprint: string }>()

// A call is given up after this long: above the longest wait of a call that connects (Microsoft Entra sign-in in the
// browser, 5 min) plus the server's timeout of introspection (2 min).
const API_TIMEOUT_MS = 8 * 60_000

/**
 * `timeout: false` for calls that run statements, transfer data or wait for the user; they are not given up. The
 * response type is the one of the route's handler (Nitro's route types); bodies are typed by the schemas in core.
 */
export async function api<R extends NitroFetchRequest, M extends 'GET' | 'POST' | 'DELETE' = 'GET'>(
  url: R,
  options?: { method?: M; body?: unknown; timeout?: false },
): Promise<TypedInternalResponse<R, unknown, Lowercase<M>>> {
  const { timeout, ...rest } = options ?? {}
  try {
    return (await fetcher(url as string, {
      ...rest,
      timeout: timeout === false ? undefined : API_TIMEOUT_MS,
    })) as TypedInternalResponse<R, unknown, Lowercase<M>>
  } catch (e) {
    const data = (e as { data?: { data?: { key?: string; params?: Record<string, string> } } }).data?.data
    if (data?.key === 'secretLocked' && data.params) vaultToUnlock.value = data.params as typeof vaultToUnlock.value
    if (data?.key === 'sshHostKeyUnknown' && data.params) {
      hostKeyToConfirm.value = data.params as unknown as typeof hostKeyToConfirm.value
    }
    throw e
  }
}

/** The error's text; errors of Colwerk itself (`key` from the server, see server/utils/colwerk.ts) in the UI's language. */
export function errorMessage(e: unknown): string {
  const err = e as {
    data?: { message?: string; data?: { key?: string; params?: Record<string, unknown> } }
    message?: string
    cause?: { name?: string }
  }
  const { key, params } = err.data?.data ?? {}
  const { t, te } = useNuxtApp().$i18n
  if (key && te(`errors.${key}`)) return t(`errors.${key}`, params ?? {})
  if (err.cause?.name === 'TimeoutError') return t('errors.requestTimeout')
  return err.data?.message ?? err.message ?? String(e)
}

/** Shows the error as a toast with `title`. */
export function toastError(title: string, e: unknown) {
  return useToast().add({ title, description: errorMessage(e), color: 'error', icon: 'i-lucide-circle-alert' })
}

/**
 * Reads the server-sent events at `url` and calls `onEvent` for each; reconnects when the stream ends
 * or fails. `fetch` instead of `EventSource`, which cannot send the token header.
 */
export async function subscribe(url: string, onEvent: (event: string, data: string) => void): Promise<never> {
  for (;;) {
    try {
      const res = await fetch(url, { headers: { 'x-colwerk-token': sessionToken.value ?? '' } })
      const reader = res.ok ? res.body?.pipeThrough(new TextDecoderStream()).getReader() : undefined
      let buffer = ''
      for (let chunk = await reader?.read(); chunk && !chunk.done; chunk = await reader!.read()) {
        buffer += chunk.value
        const blocks = buffer.split('\n\n')
        buffer = blocks.pop()!
        for (const block of blocks) {
          const field = (name: string) =>
            block
              .split('\n')
              .filter((l) => l.startsWith(`${name}:`))
              .map((l) => l.slice(name.length + 1).trimStart())
              .join('\n')
          onEvent(field('event'), field('data'))
        }
      }
    } catch {
      // Server restarted or connection dropped: try again below.
    }
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }
}
