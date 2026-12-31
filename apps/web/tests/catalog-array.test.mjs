import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build, loadConfigFromFile } from 'vite'

// Run from the repository root: node --test apps/web/tests/catalog-array.test.mjs
// Run catalog.test.mjs separately for base/current initial raw and gzip totals.
test('array-derived titles survive while only catalogue usage is cleared', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const configFile = fileURLToPath(new URL('../vite.config.ts', import.meta.url))
  const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, configFile, root)
  assert.ok(loaded)
  const catalog = loaded.config.plugins.flat(Infinity).find((plugin) => plugin?.name === 'component-catalog')
  assert.ok(catalog)
  const cases = [
    { declaration: 'const entries = [fields]', title: 'entries[0].usage' },
    { declaration: 'const items = [fields]; const entries = items', title: 'entries[0].usage' },
    { declaration: 'const entries = [[fields]]', title: 'entries[0][0].usage' },
    { declaration: 'const items = [fields]; const entries = [...items]', title: 'entries[0].usage' },
    { declaration: 'const entries = [, fields]', title: 'entries[1].usage' },
  ]
  for (const [index, fixture] of cases.entries()) {
    for (const query of ['?catalog', '']) {
      const id = `/components/catalog-array-${index}/meta.ts${query}`
      const result = await build({
        root,
        configFile: false,
        logLevel: 'error',
        plugins: [{
          name: 'catalog-array-fixture',
          resolveId(source) { if (source === id) return id },
          load(source) {
            if (source !== id) return
            return `
              const fields = { usage: 'Snowball' }
              ${fixture.declaration}
              export const meta = { ...fields, title: ${fixture.title} }
            `
          },
        }, catalog],
        build: {
          write: false,
          minify: false,
          lib: { entry: id, formats: ['es'], fileName: 'array-fixture' },
        },
      })
      const outputs = (Array.isArray(result) ? result : [result]).flatMap((item) => item.output)
      const entry = outputs.find((item) => item.type === 'chunk' && item.isEntry)
      assert.ok(entry)
      const module = await import(`data:text/javascript;base64,${Buffer.from(entry.code).toString('base64')}`)
      const label = `${query || 'detail'}: ${fixture.declaration}`
      assert.equal(module.meta.title, 'Snowball', label)
      assert.equal(module.meta.usage, query ? '' : 'Snowball', label)
    }
  }
})
