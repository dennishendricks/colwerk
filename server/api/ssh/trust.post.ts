// Trusts the host key of an SSH server that the user confirmed after the error `sshHostKeyUnknown`, until Colwerk quits
import { trustHostKey } from '#core'

export default defineEventHandler(async (event) => {
  const b = (await readBody(event)) ?? {}
  if (typeof b.host !== 'string' || !Number.isInteger(b.port) || typeof b.fingerprint !== 'string') {
    throw createError({ statusCode: 400, message: 'host, port and fingerprint are required' })
  }
  // Only the key a connect was just refused with: a caller cannot slip in a key of its own choice.
  if (!trustHostKey(b.host, b.port, b.fingerprint)) {
    throw createError({ statusCode: 409, message: 'No connect is waiting for this host key' })
  }
  return { ok: true }
})
