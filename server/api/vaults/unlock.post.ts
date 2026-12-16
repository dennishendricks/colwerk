import { secrets } from '#core'
import { z } from 'zod'

const text = z
  .custom<string>()
  .optional()
  .transform((v) => (typeof v === 'string' && v ? v : undefined))
const unlockBody = z
  .object({
    provider: z.enum(['bitwarden', 'bitwarden-sm', 'keepassxc'], { error: 'Invalid unlock request' }),
    secret: z.string({ error: 'Invalid unlock request' }),
    database: text,
    keyFile: text,
  })
  .refine((b) => b.provider !== 'keepassxc' || b.database, 'Database is required')

// Unlocks a password manager for secret references (core/connections/secrets.ts); the secret is kept in memory until Colwerk quits.
export default defineEventHandler(async (event) => {
  const { provider, secret, database, keyFile } = await readBodyWith(event, unlockBody)
  await dbCall(() => secrets.unlock({ provider, database, keyFile, secret }))
  return { ok: true }
})
