import { drivers, stopServerSession } from '#core'
import { z } from 'zod'

const stopBody = z.object({ action: z.enum(['cancel', 'terminate'], { error: 'Invalid action' }) })

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const session = decodeURIComponent(getRouterParam(event, 'session')!)
  const { action } = await readBodyWith(event, stopBody)
  const { dialect } = await store.get(id)
  if (!drivers.find((d) => d.dialect === dialect)?.capabilities.sessionActions.includes(action)) {
    throw createError({
      statusCode: 400,
      message: 'This action is not available for this database.',
      data: { key: 'sessionActionUnsupported' },
    })
  }
  await dbCall(() => stopServerSession(workbench, id, session, action))
  return { ok: true }
})
