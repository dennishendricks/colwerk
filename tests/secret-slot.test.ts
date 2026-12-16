// Secrets of the data directory (core/platform/secret-slot.ts): keychain first, otherwise a 0600 file
import { test } from 'bun:test'
import { readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { type Keychain, KeychainUnavailable } from '../core/platform/keychain.ts'
import { secretSlot } from '../core/platform/secret-slot.ts'
import { assertEquals, assertRejects } from './assert.ts'
import { tempDir } from './helpers.ts'

class FakeKeychain implements Keychain {
  value?: string
  constructor(
    private error?: Error,
    private readBack = true,
  ) {}

  async get() {
    if (this.error) throw this.error
    return this.value
  }

  async set(secret: string) {
    if (this.readBack) this.value = secret
  }
}

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  )

async function withFile(fn: (file: string) => Promise<void>) {
  const dir = await tempDir()
  try {
    await fn(join(dir, 'sub', 'secret'))
  } finally {
    await rm(dir, { recursive: true })
  }
}

test('secretSlot: a new secret goes into the keychain, without a file', () =>
  withFile(async (file) => {
    const chain = new FakeKeychain()
    assertEquals(await secretSlot(chain, file, () => 'new'), 'new')
    assertEquals(chain.value, 'new')
    assertEquals(await exists(file), false)
  }))

test('secretSlot: without create nothing is stored', () =>
  withFile(async (file) => {
    const chain = new FakeKeychain()
    assertEquals(await secretSlot(chain, file), undefined)
    assertEquals(await secretSlot(null, file), undefined)
    assertEquals(chain.value, undefined)
    assertEquals(await exists(file), false)
  }))

test('secretSlot: a secret of the file moves into the keychain', () =>
  withFile(async (file) => {
    await secretSlot(null, file, () => 'old')
    assertEquals(await secretSlot(new FakeKeychain(), file), 'old')
    assertEquals(await exists(file), true)
    const chain = new FakeKeychain()
    assertEquals(await secretSlot(chain, file, () => 'new'), 'old')
    assertEquals(chain.value, 'old')
    assertEquals(await exists(file), false)
  }))

test('secretSlot: a keychain that does not give the secret back keeps the file', () =>
  withFile(async (file) => {
    await secretSlot(null, file, () => 'old')
    await assertRejects(() => secretSlot(new FakeKeychain(undefined, false), file, () => 'new'))
    assertEquals(await readFile(file, 'utf8'), 'old')
  }))

test('secretSlot: without keychain the file is used, mode 0600; other keychain errors surface', () =>
  withFile(async (file) => {
    const unavailable = new FakeKeychain(new KeychainUnavailable('no secret service'))
    assertEquals(await secretSlot(unavailable, file, () => 'a'), 'a')
    assertEquals(await secretSlot(unavailable, file, () => 'b'), 'a')
    if (process.platform !== 'win32') assertEquals((await stat(file)).mode & 0o777, 0o600)
    await assertRejects(() => secretSlot(new FakeKeychain(new Error('access denied')), file, () => 'c'))
  }))

test('secretSlot: a file written in the meantime is not overwritten', () =>
  withFile(async (file) => {
    await secretSlot(null, file, () => 'first')
    await writeFile(file, '')
    await assertRejects(() => secretSlot(null, file, () => 'second'))
    assertEquals(await readFile(file, 'utf8'), '')
  }))
