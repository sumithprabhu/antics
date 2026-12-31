import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build, loadConfigFromFile } from 'vite'

// Run from the repository root:
// node --test apps/web/tests/catalog*.test.mjs
// See catalog-recovery.test.mjs for browser prerequisites.
// catalog.test.mjs prints before/after raw and gzip totals and reachability.
test('repeated spreads combine shared initializer retention requirements', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const configFile = fileURLToPath(new URL('../vite.config.ts', import.meta.url))
  const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, configFile, root)
  assert.ok(loaded)
  const catalog = loaded.config.plugins.flat(Infinity).find((plugin) => plugin?.name === 'component-catalog')
  assert.ok(catalog)
  for (const spreads of ['...base, ...fields', '...fields, ...base']) {
    for (const query of ['?catalog', '']) {
      const id = `/components/catalog-shared-spreads/meta.ts${query}`
      const result = await build({
        root,
        configFile: false,
        logLevel: 'error',
        plugins: [{
          name: 'catalog-shared-spreads-fixture',
          resolveId(source) { if (source === id) return id },
          load(source) {
            if (source !== id) return
            return `
              const fields = { usage: 'Snowball' }
              const base = { ...fields, get title() { return this.usage } }
              export const meta = { ${spreads} }
            `
          },
        }, catalog],
        build: {
          write: false,
          minify: false,
          lib: { entry: id, formats: ['es'], fileName: 'shared-spreads-fixture' },
        },
      })
      const outputs = (Array.isArray(result) ? result : [result]).flatMap((item) => item.output)
      const entry = outputs.find((item) => item.type === 'chunk' && item.isEntry)
      assert.ok(entry)
      const fixture = await import(`data:text/javascript;base64,${Buffer.from(entry.code).toString('base64')}`)
      const label = `${query || 'detail'}: ${spreads}`
      assert.equal(fixture.meta.title, 'Snowball', label)
      assert.equal(fixture.meta.usage, query ? '' : 'Snowball', label)
    }
  }
})
