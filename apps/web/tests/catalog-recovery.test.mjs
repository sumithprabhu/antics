import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { preview } from 'vite'

// Build first: npm run build -w web -- --manifest
// Run: node --test apps/web/tests/catalog-recovery.test.mjs
// Optional PLAYWRIGHT_PACKAGE points to a package.json with playwright-core.
test('metadata fetch failure recovers through a fresh document', async () => {
  const require = createRequire(process.env.PLAYWRIGHT_PACKAGE ?? join(process.env.HOME, 'antics-browser/package.json'))
  const { chromium } = require('playwright-core')
  const root = fileURLToPath(new URL('../', import.meta.url))
  const server = await preview({ root, preview: { host: '127.0.0.1', port: 4173, strictPort: true } })
  let browser
  try {
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium',
      headless: true,
    })
    const page = await browser.newPage()
    page.setDefaultTimeout(15000)
    let blocked = 0
    let restored = false
    // Identify metadata by the production manifest, avoiding demo requests.
    const { readFile } = await import('node:fs/promises')
    const manifest = JSON.parse(await readFile(join(root, 'dist/.vite/manifest.json'), 'utf8'))
    const entry = Object.entries(manifest).find(([key]) => /\/snow-pile\/meta\.ts$/.test(key))
    assert.ok(entry, 'Build with --manifest to identify the full metadata chunk')
    const chunk = entry[1].file
    await page.route(`**/${chunk}`, async (route) => {
      if (!restored) {
        blocked++
        await route.abort('internetdisconnected')
      } else {
        await route.continue()
      }
    })
    await page.goto('http://127.0.0.1:4173/discover/snow-pile', { waitUntil: 'domcontentloaded' })
    await page.getByRole('alert').waitFor()
    assert.ok(blocked > 0, 'The initial metadata request must fail')
    restored = true
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
      page.getByRole('button', { name: 'Reload page', exact: true }).click(),
    ])
    await page.getByRole('heading', { name: 'Snow Pile', exact: true }).waitFor()
    await page.getByRole('heading', { name: 'Props', exact: true }).waitFor()
    assert.equal(await page.getByRole('alert').count(), 0)
  } finally {
    try {
      await browser?.close()
    } finally {
      await new Promise((resolve, reject) => server.httpServer.close((error) => error ? reject(error) : resolve()))
    }
  }
})
