import { connectionBody, connectsDifferently } from '#core'
import { z } from 'zod'

const saveBody = z.object({ confirmed: z.custom<boolean>().optional() }).and(connectionBody)

// Sessions are closed only when the connection connects differently; that rolls back open transactions, so with one
// open the save is refused until the client confirms it (`confirmed`).
export default defineEventHandler(async (event) => {
  const { confirmed, ...input } = await readBodyWith(event, saveBody)
  const before = await store.get(input.id).catch(() => undefined)
  const close = !before || connectsDifferently(before, await store.resolve(input))
  if (close && confirmed !== true && workbench.hasOpenTransaction(input.id)) {
    throw createError({
      statusCode: 409,
      message: 'A tab of the connection has a transaction open',
      data: { key: 'openTransaction' },
    })
  }
  await store.save(input)
  if (close) await closeSessions(input.id)
  return { ...(await store.list()).find((c) => c.id === input.id)!, sessionsClosed: close }
})
