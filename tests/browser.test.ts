// Browser smoke test of the compiled binary (`bun run compile`) with Playwright: the client loads without errors, and a
// query typed into the editor of a tab on the demo database runs and shows its result in the grid.
// Skipped without a build; needs Chromium (`bunx playwright install chromium`).
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { stat } from 'node:fs/promises'
import { type Browser, chromium } from 'playwright'
import { tempDir } from './helpers.ts'

// COLWERK_BINARY: another build of the same executable, e.g. the sidecar of `bun run desktop` in the release.
const binary = process.env.COLWERK_BINARY ?? `dist/colwerk${process.platform === 'win32' ? '.exe' : ''}`
const built = await stat(binary).then(
  () => true,
  () => false,
)

describe.skipIf(!built)('browser smoke test', () => {
  let server: Bun.Subprocess<'ignore', 'pipe', 'ignore'>
  let browser: Browser
  let url: string

  beforeAll(async () => {
    server = Bun.spawn([binary], {
      // Without PATH the launcher finds no browser to open.
      env: { ...process.env, PATH: '', COLWERK_DATA_DIR: await tempDir(), COLWERK_KEYCHAIN: 'off' },
      stdout: 'pipe',
      stderr: 'ignore',
    })
    const reader = server.stdout.pipeThrough(new TextDecoderStream()).getReader()
    let out = ''
    let match: RegExpMatchArray | null = null
    while (!match) {
      const { value, done } = await reader.read()
      if (done) throw new Error(`binary exited: ${out}`)
      out += value
      match = out.match(/(http:\/\/127\.0\.0\.1:\d+)\/#token=(\w+)/)
    }
    reader.releaseLock()
    const [, base, token] = match as [string, string, string]
    url = match[0]
    // The demo database of the guided tours; the client opens a tab on it.
    const res = await fetch(`${base}/api/demo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-colwerk-token': token },
      body: '{}',
    })
    if (!res.ok) throw new Error(`/api/demo: ${res.status}`)
    browser = await chromium.launch()
  })

  afterAll(async () => {
    await browser?.close()
    server?.kill()
    await server?.exited
  })

  test('runs a query in the editor and shows the result', async () => {
    const page = await browser.newPage()
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()))
    // The update check asks GitHub, which answers 403 once the runner's IP used up its rate limit.
    await page.route('https://api.github.com/**', (route) =>
      route.fulfill({ json: { tag_name: 'v0.0.0', html_url: '' } }),
    )
    await page.goto(url)
    await page.locator('.cm-content').click()
    await page.keyboard.type('select 6 * 7 as answer')
    await page.keyboard.press('ControlOrMeta+Enter')
    await page.locator('[data-tour="grid"]').getByText('42', { exact: true }).waitFor()
    expect(errors).toEqual([])
  }, 30_000)
})
