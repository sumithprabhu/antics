import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build, loadConfigFromFile } from 'vite'

// Run from the repository root:
// node --test apps/web/tests/catalog-getter.test.mjs
// Also run node --test apps/web/tests/catalog*.test.mjs explicitly.
// catalog.test.mjs prints measured before/after initial JavaScript byte totals
// and whether each oversized chunk is statically reachable from an entry.
test('getter titles evaluate before catalogue documentation is cleared', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const configFile = fileURLToPath(new URL('../vite.config.ts', import.meta.url))
  const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, configFile, root)
  assert.ok(loaded)
  const catalog = loaded.config.plugins.flat(Infinity).find((plugin) => plugin?.name === 'component-catalog')
  assert.ok(catalog)
  for (const spread of [false, true]) {
    for (const query of ['?catalog', '']) {
      const id = `/components/catalog-getter/meta.ts${query}`
      const result = await build({
        root,
        configFile: false,
        logLevel: 'error',
        plugins: [{
          name: 'catalog-getter-fixture',
          resolveId(source) { if (source === id) return id },
          load(source) {
            if (source !== id) return
            return `
              const fields = { usage: 'Snowball' }
              export const meta = {
                ${spread ? '...fields' : "usage: 'Snowball'"},
                get title() { return this.usage }
              }
            `
          },
        }, catalog],
        build: {
          write: false,
          minify: false,
          lib: { entry: id, formats: ['es'], fileName: 'getter-fixture' },
        },
      })
      const outputs = (Array.isArray(result) ? result : [result]).flatMap((item) => item.output)
      const entry = outputs.find((item) => item.type === 'chunk' && item.isEntry)
      assert.ok(entry)
      const fixture = await import(`data:text/javascript;base64,${Buffer.from(entry.code).toString('base64')}`)
      assert.equal(fixture.meta.title, 'Snowball', `${query || 'detail'}, spread=${spread}`)
      assert.equal(fixture.meta.usage, query ? '' : 'Snowball')
    }
  }
})
