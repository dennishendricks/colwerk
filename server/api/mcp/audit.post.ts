import { auditRetentions } from '#core'
import { z } from 'zod'

const auditBody = z.object({
  retentionDays: z.custom<(typeof auditRetentions)[number]>(
    (v) => (auditRetentions as readonly unknown[]).includes(v),
    'Invalid retention',
  ),
})

export default defineEventHandler(async (event) => {
  const { retentionDays } = await readBodyWith(event, auditBody)
  await setAuditRetention(retentionDays)
  return { ok: true }
})
