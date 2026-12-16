import { connectionBody } from '#core'

export default defineEventHandler(async (event) => {
  const config = await store.resolve(await readBodyWith(event, connectionBody))
  await dbCall(() => workbench.test(config))
  return { ok: true }
})
