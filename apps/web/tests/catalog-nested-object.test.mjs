import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build, loadConfigFromFile } from 'vite'

// After npm ci, run from the repository root:
// node --test apps/web/tests/catalog*.test.mjs
// See catalog-recovery.test.mjs for browser prerequisites and the required build.
// catalog.test.mjs also requires git, tar, and its recorded base commit locally;
// it reports before/after raw and gzipped initial JavaScript totals.
test('nested object reads retain titles while only catalogue usage is cleared', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const configFile = fileURLToPath(new URL('../vite.config.ts', import.meta.url))
  const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, configFile, root)
  assert.ok(loaded)
  const catalog = loaded.config.plugins.flat(Infinity).find((plugin) => plugin?.name === 'component-catalog')
  assert.ok(catalog)
  for (const query of ['?catalog', '']) {
    const id = `/components/catalog-nested-object/meta.ts${query}`
    const result = await build({
      root,
      configFile: false,
      logLevel: 'error',
      plugins: [{
        name: 'catalog-nested-object-fixture',
        resolveId(source) { if (source === id) return id },
        load(source) {
          if (source !== id) return
          return `
            const fields = { usage: 'Snowball' }
            const context = { fields }
            export const meta = { ...fields, title: context.fields.usage }
          `
        },
      }, catalog],
      build: {
        write: false,
        minify: false,
        lib: { entry: id, formats: ['es'], fileName: 'nested-object-fixture' },
      },
    })
    const outputs = (Array.isArray(result) ? result : [result]).flatMap((item) => item.output)
    const entry = outputs.find((item) => item.type === 'chunk' && item.isEntry)
    assert.ok(entry)
    const fixture = await import(`data:text/javascript;base64,${Buffer.from(entry.code).toString('base64')}`)
    assert.equal(fixture.meta.title, 'Snowball', `${query || 'detail'} must retain the searchable title`)
    assert.equal(fixture.meta.usage, query ? '' : 'Snowball')
  }
})
