import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build, loadConfigFromFile } from 'vite'

// After npm ci, run from the repository root:
// node --test apps/web/tests/catalog*.test.mjs
// catalog.test.mjs requires git, tar, and its recorded base commit locally;
// it prints before/after raw and gzip totals for statically reachable JS.
// Build the website with --manifest and provide the browser prerequisites
// documented in catalog-recovery.test.mjs before running the full suite.
test('conditional aliases preserve searchable titles before catalogue docs are cleared', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const configFile = fileURLToPath(new URL('../vite.config.ts', import.meta.url))
  const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, configFile, root)
  assert.ok(loaded)
  const catalog = loaded.config.plugins.flat(Infinity).find((plugin) => plugin?.name === 'component-catalog')
  assert.ok(catalog)
  for (const flag of [true, false]) {
    for (const alias of [false, true]) {
      for (const query of ['?catalog', '']) {
        const id = `/components/catalog-conditional-${flag}-${alias}/meta.ts${query}`
        const result = await build({
          root,
          configFile: false,
          logLevel: 'error',
          plugins: [{
            name: 'catalog-conditional-fixture',
            resolveId(source) { if (source === id) return id },
            load(source) {
              if (source !== id) return
              return `
                const flag = ${flag}
                const fields = { usage: 'Snowball' }
                const fallback = { usage: 'Snowball' }
                const selected = flag ? fields : fallback
                ${alias ? 'const chosen = selected' : ''}
                export const meta = {
                  ...fields,
                  ...fallback,
                  title: ${alias ? 'chosen' : 'selected'}.usage
                }
              `
            },
          }, catalog],
          build: {
            write: false,
            minify: false,
            lib: { entry: id, formats: ['es'], fileName: 'conditional-fixture' },
          },
        })
        const outputs = (Array.isArray(result) ? result : [result]).flatMap((item) => item.output)
        const entry = outputs.find((item) => item.type === 'chunk' && item.isEntry)
        assert.ok(entry)
        const fixture = await import(`data:text/javascript;base64,${Buffer.from(entry.code).toString('base64')}`)
        const label = `${query || 'detail'}: flag=${flag}, alias=${alias}`
        assert.equal(fixture.meta.title, 'Snowball', label)
        assert.equal(fixture.meta.usage, query ? '' : 'Snowball', label)
      }
    }
  }
  for (const query of ['?catalog', '']) {
    const id = `/components/catalog-nullish/meta.ts${query}`
    const result = await build({
      root,
      configFile: false,
      logLevel: 'error',
      plugins: [{
        name: 'catalog-nullish-fixture',
        resolveId(source) { if (source === id) return id },
        load(source) {
          if (source !== id) return
          return `
            const fields = { usage: 'Snowball' }
            const runtimeOverride = undefined
            const chosen = runtimeOverride ?? fields
            export const meta = { ...fields, title: chosen.usage }
          `
        },
      }, catalog],
      build: {
        write: false,
        minify: false,
        lib: { entry: id, formats: ['es'], fileName: 'nullish-fixture' },
      },
    })
    const outputs = (Array.isArray(result) ? result : [result]).flatMap((item) => item.output)
    const entry = outputs.find((item) => item.type === 'chunk' && item.isEntry)
    assert.ok(entry)
    const fixture = await import(`data:text/javascript;base64,${Buffer.from(entry.code).toString('base64')}`)
    const label = `${query || 'detail'}: undefined runtime override`
    assert.equal(fixture.meta.title, 'Snowball', label)
    assert.equal(fixture.meta.usage, query ? '' : 'Snowball', label)
  }
})
