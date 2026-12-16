// Trusts the host key of an SSH server that the user confirmed after the error `sshHostKeyUnknown`, until Colwerk quits
import { trustHostKey } from '#core'
import { z } from 'zod'

const required = 'host, port and fingerprint are required'
const trustBody = z.object({
  host: z.string({ error: required }),
  port: z.int({ error: required }),
  fingerprint: z.string({ error: required }),
})

export default defineEventHandler(async (event) => {
  const b = await readBodyWith(event, trustBody)
  // Only the key a connect was just refused with: a caller cannot slip in a key of its own choice.
  if (!trustHostKey(b.host, b.port, b.fingerprint)) {
    throw createError({ statusCode: 409, message: 'No connect is waiting for this host key' })
  }
  return { ok: true }
})
