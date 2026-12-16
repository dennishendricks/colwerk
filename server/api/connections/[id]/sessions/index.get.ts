import { serverSessions } from '#core'

export default defineEventHandler((event) => {
  const id = getRouterParam(event, 'id')!
  return dbCall(() => serverSessions(workbench, id))
})
