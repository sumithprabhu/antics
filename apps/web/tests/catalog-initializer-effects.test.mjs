import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build, loadConfigFromFile } from 'vite'

// Run from the repository root after npm ci:
// node --test apps/web/tests/catalog*.test.mjs
// The recovery test requires a website build with --manifest and the browser
// prerequisites documented in catalog-recovery.test.mjs. catalog.test.mjs
// requires its recorded Git base and tar, and prints raw/gzipped initial totals.
test('omitted usage initializer preserves the searchable title assignment', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const configFile = fileURLToPath(new URL('../vite.config.ts', import.meta.url))
  const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, configFile, root)
  assert.ok(loaded)
  const catalog = loaded.config.plugins.flat(Infinity).find((plugin) => plugin?.name === 'component-catalog')
  assert.ok(catalog)
  for (const query of ['?catalog', '']) {
    const id = `/components/catalog-initializer-effects/meta.ts${query}`
    const result = await build({
      root,
      configFile: false,
      logLevel: 'error',
      plugins: [{
        name: 'catalog-initializer-effects-fixture',
        resolveId(source) { if (source === id) return id },
        load(source) {
          if (source !== id) return
          return "let title = 'Draft'; export const meta = { usage: (title = 'Snowball'), title }"
        },
      }, catalog],
      build: {
        write: false,
        lib: { entry: id, formats: ['es'], fileName: 'initializer-effects-fixture' },
      },
    })
    const outputs = (Array.isArray(result) ? result : [result]).flatMap((item) => item.output)
    const entry = outputs.find((item) => item.type === 'chunk' && item.isEntry)
    assert.ok(entry)
    const fixture = await import(`data:text/javascript;base64,${Buffer.from(entry.code).toString('base64')}`)
    assert.equal(fixture.meta.title, 'Snowball', `${query || 'detail'} must preserve initializer effects`)
    assert.equal(fixture.meta.usage, query ? '' : 'Snowball')
  }
})
