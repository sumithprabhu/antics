import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build, loadConfigFromFile } from 'vite'

// Run from the repository root:
// node --test apps/web/tests/catalog-helper.test.mjs
test('helper-derived catalogue titles retain their source documentation fields', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const configFile = fileURLToPath(new URL('../vite.config.ts', import.meta.url))
  const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, configFile, root)
  assert.ok(loaded)
  const catalog = loaded.config.plugins.flat(Infinity).find((plugin) => plugin?.name === 'component-catalog')
  assert.ok(catalog)
  for (const helper of [
    { declaration: 'const titleFor = (entry) => entry.usage', title: 'titleFor(fields)' },
    { declaration: 'const titleFor = ({ entry }) => entry.usage', title: 'titleFor({ entry: fields })' },
    { declaration: 'const titleFor = ([entry]) => entry.usage', title: 'titleFor([fields])' },
    { declaration: 'const getFields = () => fields', title: 'getFields().usage' },
    { declaration: 'function getFields() { return fields }', title: 'getFields().usage' },
    {
      fields: "{ usage: 'Snowball', makeTitle() { return this.usage } }",
      declaration: '',
      title: 'fields.makeTitle()',
    },
  ]) {
  for (const query of ['?catalog', '']) {
    const id = `/components/catalog-helper/meta.ts${query}`
    const result = await build({
      root,
      configFile: false,
      logLevel: 'error',
      plugins: [{
        name: 'catalog-helper-fixture',
        resolveId(source) { if (source === id) return id },
        load(source) {
          if (source !== id) return
          return `
            const fields = ${helper.fields ?? "{ usage: 'Snowball' }"}
            ${helper.declaration}
            export const meta = { ...fields, title: ${helper.title} }
          `
        },
      }, catalog],
      build: {
        write: false,
        minify: false,
        lib: { entry: id, formats: ['es'], fileName: 'helper-fixture' },
      },
    })
    const outputs = (Array.isArray(result) ? result : [result]).flatMap((item) => item.output)
    const entry = outputs.find((item) => item.type === 'chunk' && item.isEntry)
    assert.ok(entry)
    const fixture = await import(`data:text/javascript;base64,${Buffer.from(entry.code).toString('base64')}`)
    assert.equal(fixture.meta.title, 'Snowball', `${query || 'detail'} must retain the searchable title via ${helper.title}`)
    assert.equal(fixture.meta.usage, query ? '' : 'Snowball')
  }
  }
})
