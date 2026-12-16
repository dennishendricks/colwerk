// Sets the masked and unmasked columns of a connection without closing its sessions (unlike saving the connection).
import { parseColumnList } from '#core'
import { z } from 'zod'

// Lists of column names, cleaned up by parseColumnList.
const maskingBody = z.object({
  maskColumns: z.custom<string[]>().optional(),
  unmaskColumns: z.custom<string[]>().optional(),
})

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const body = await readBodyWith(event, maskingBody)
  const connection = await store.get(id)
  await store.save({
    ...connection,
    maskColumns: parseColumnList(body.maskColumns),
    unmaskColumns: parseColumnList(body.unmaskColumns),
  })
  return (await store.list()).find((c) => c.id === id)!
})
