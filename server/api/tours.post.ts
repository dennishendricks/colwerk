// Sets the status of one guided tour; answers with the states of all tours
import { tourStatuses } from '#core'
import { z } from 'zod'

const required = 'id and a valid status are required'
const tourBody = z.object({
  id: z.string({ error: required }).min(1, required),
  status: z.enum(['open', ...tourStatuses], { error: required }),
})

export default defineEventHandler(async (event) => {
  const { id, status } = await readBodyWith(event, tourBody)
  return setTourStatus(id, status)
})
