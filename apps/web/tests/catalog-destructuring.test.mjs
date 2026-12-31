import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build, loadConfigFromFile } from 'vite'

// Run from the repository root after npm ci:
// node --test apps/web/tests/catalog-destructuring.test.mjs
// Also run catalog-single-evaluation.test.mjs and catalog.test.mjs explicitly.
// catalog.test.mjs requires git, tar, and its recorded base commit locally;
// it prints raw/gzipped initial totals and labels oversized chunks by reachability.
// For catalog-recovery.test.mjs, first build the website with --manifest and
// provide PLAYWRIGHT_PACKAGE and CHROMIUM_PATH as documented in that file.
test('destructured titles survive while catalogue usage is omitted', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const configFile = fileURLToPath(new URL('../vite.config.ts', import.meta.url))
  const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, configFile, root)
  assert.ok(loaded)
  const catalog = loaded.config.plugins.flat(Infinity).find((plugin) => plugin?.name === 'component-catalog')
  assert.ok(catalog)
  const declarations = [
    { declaration: 'const { usage: title } = fields', title: 'title' },
    { declaration: 'const wrapper = { entry: fields }; const { entry } = wrapper', title: 'entry.usage' },
    { declaration: 'const wrapper = { entry: fields }; let entry; ({ entry } = wrapper)', title: 'entry.usage' },
    { declaration: 'const wrapper = [{ entry: fields }]; const [{ entry }] = wrapper', title: 'entry.usage' },
    { declaration: 'const wrapper = [{ entry: fields }]; let entry; ([{ entry }] = wrapper)', title: 'entry.usage' },
    { declaration: 'const [selected] = [fields]', title: 'selected.usage' },
    { declaration: 'let selected; selected = fields', title: 'selected.usage' },
    { declaration: 'let selected; [selected] = [fields]', title: 'selected.usage' },
    { declaration: "let title = 'Draft'; ({ usage: title } = fields)", title: 'title' },
    { declaration: "let title = 'Draft'; for (const entry of [fields]) title = entry.usage", title: 'title' },
    { declaration: "const entries = [fields]; const selected = entries; let title = 'Draft'; for (const entry of selected) title = entry.usage", title: 'title' },
    { declaration: "let title = 'Draft'; for (const { usage } of [fields]) title = usage", title: 'title' },
    { declaration: "let title = 'Draft'; for (const [entry] of [[fields]]) title = entry.usage", title: 'title' },
  ]
  for (const { declaration, title, query, index } of declarations.flatMap((fixture, index) =>
    ['?catalog', ''].map((query) => ({ ...fixture, query, index })))) {
    const id = `/components/catalog-destructuring-${index}/meta.ts${query}`
    const result = await build({
      root,
      configFile: false,
      logLevel: 'error',
      plugins: [{
        name: 'catalog-destructuring-fixture',
        resolveId(source) { if (source === id) return id },
        load(source) {
          if (source !== id) return
          return `
            const fields = { usage: 'Snowball' }
            ${declaration}
            export const meta = { ...fields, title: ${title} }
          `
        },
      }, catalog],
      build: {
        write: false,
        minify: false,
        lib: { entry: id, formats: ['es'], fileName: 'destructuring-fixture' },
      },
    })
    const outputs = (Array.isArray(result) ? result : [result]).flatMap((item) => item.output)
    const entry = outputs.find((item) => item.type === 'chunk' && item.isEntry)
    assert.ok(entry)
    const fixture = await import(`data:text/javascript;base64,${Buffer.from(entry.code).toString('base64')}`)
    const label = `${query || 'detail'}: ${declaration}`
    assert.equal(fixture.meta.title, 'Snowball', `${label} must retain the searchable title`)
    assert.equal(fixture.meta.usage, query ? '' : 'Snowball', label)
  }
})
