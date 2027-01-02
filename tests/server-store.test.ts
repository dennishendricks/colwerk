// The server's connection store (server/utils/colwerk.ts): errors of Colwerk itself reach the UI with their text key
import { test } from 'bun:test'
import { rm } from 'node:fs/promises'
import { ConnectionStore } from '../core/connections/store.ts'
import { assertEquals } from './assert.ts'
import { httpErrorOf, serverGlobals, tempDir } from './helpers.ts'

serverGlobals()

// Through a variable, so that type checking (tsconfig.bun.json) does not follow it into the Nitro sources.
const path = '../server/utils/colwerk.ts'
const { ServerStore } = (await import(path)) as { ServerStore: typeof ConnectionStore }

test('a missing encryption key answers 400 with the key of its UI text', async () => {
  const dir = await tempDir()
  try {
    const conn = { id: 'c1', name: 'c', dialect: 'postgres' as const, password: 'geheim' }
    await new ConnectionStore(dir, null).save(conn)
    await rm(`${dir}/secret.key`)
    const store = new ServerStore(dir, null)
    for (const call of [
      () => store.get('c1'),
      () => store.resolve({ ...conn, password: undefined }),
      () => store.save({ ...conn, password: 'neu' }),
      () => store.maskKey(),
    ]) {
      const { statusCode, data } = await httpErrorOf(call)
      assertEquals([statusCode, (data as { key: string }).key], [400, 'encryptionKeyMissing'])
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
