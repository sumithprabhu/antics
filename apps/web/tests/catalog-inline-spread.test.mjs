import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build, loadConfigFromFile } from 'vite'

// Run from the repository root:
// node --test apps/web/tests/catalog*.test.mjs
test('inline spread receivers retain titles before catalogue usage is cleared', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const configFile = fileURLToPath(new URL('../vite.config.ts', import.meta.url))
  const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, configFile, root)
  assert.ok(loaded)
  const catalog = loaded.config.plugins.flat(Infinity).find((plugin) => plugin?.name === 'component-catalog')
  assert.ok(catalog)
  const titles = [
    '({ ...fields }).usage',
    "({ ...fields })['usage']",
    '({ ...{ ...fields } }).usage',
  ]
  for (const [index, title] of titles.entries()) {
    for (const query of ['?catalog', '']) {
      const id = `/components/catalog-inline-spread-${index}/meta.ts${query}`
      const result = await build({
        root,
        configFile: false,
        logLevel: 'error',
        plugins: [{
          name: 'catalog-inline-spread-fixture',
          resolveId(source) { if (source === id) return id },
          load(source) {
            if (source !== id) return
            return `
              const fields = { usage: 'Snowball' }
              export const meta = { ...fields, title: ${title} }
            `
          },
        }, catalog],
        build: {
          write: false,
          minify: false,
          lib: { entry: id, formats: ['es'], fileName: 'inline-spread-fixture' },
        },
      })
      const outputs = (Array.isArray(result) ? result : [result]).flatMap((item) => item.output)
      const entry = outputs.find((item) => item.type === 'chunk' && item.isEntry)
      assert.ok(entry)
      const fixture = await import(`data:text/javascript;base64,${Buffer.from(entry.code).toString('base64')}`)
      const label = `${query || 'detail'}: ${title}`
      assert.equal(fixture.meta.title, 'Snowball', label)
      assert.equal(fixture.meta.usage, query ? '' : 'Snowball', label)
    }
  }
})
