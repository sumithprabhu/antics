import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build, loadConfigFromFile } from 'vite'

// Run from the repository root:
// node --test apps/web/tests/catalog*.test.mjs
// Composed initializers intentionally retain their page-only literals. Only
// direct terminal object exports qualify for compile-time literal removal.
test('catalogue projection preserves runtime branches and limits literal removal', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const loaded = await loadConfigFromFile(
    { command: 'build', mode: 'production' },
    fileURLToPath(new URL('../vite.config.ts', import.meta.url)),
    root,
  )
  assert.ok(loaded)
  const catalog = loaded.config.plugins.flat(Infinity).find((plugin) => plugin?.name === 'component-catalog')
  assert.ok(catalog)
  const markerA = 'catalog-branch-page-only-A-26b4'
  const markerB = 'catalog-branch-page-only-B-26b4'
  for (const conditional of [false, true]) {
    for (const query of ['?catalog', '']) {
      const id = `/components/catalog-projection-boundary-${conditional}/meta.ts${query}`
      const initializer = conditional
        ? `flag ? { ...common, title: 'A', usage: ${JSON.stringify(markerA)} } : { ...common, title: 'B', usage: ${JSON.stringify(markerB)} }`
        : `{ title: 'A', usage: ${JSON.stringify(markerA)}, props: [], tryIt: ${JSON.stringify(markerB)}, reducedMotion: 'Still' }`
      const result = await build({
        root,
        configFile: false,
        logLevel: 'error',
        plugins: [{
          name: 'catalog-projection-boundary-fixture',
          resolveId(source) { if (source === id) return id },
          load(source) {
            if (source !== id) return
            return `
              const flag = globalThis.__catalogProjectionFlag
              const common = { props: [], tryIt: 'Try', reducedMotion: 'Still' }
              export const meta = ${initializer}
            `
          },
        }, catalog],
        build: {
          write: false,
          minify: false,
          lib: { entry: id, formats: ['es'], fileName: 'projection-boundary' },
        },
      })
      const outputs = (Array.isArray(result) ? result : [result]).flatMap((item) => item.output)
      const entry = outputs.find((item) => item.type === 'chunk' && item.isEntry)
      assert.ok(entry)
      const retainsLiterals = conditional || !query
      assert.equal(entry.code.includes(markerA), retainsLiterals, 'Inspect branch A documentation in the emitted chunk')
      assert.equal(entry.code.includes(markerB), retainsLiterals, 'Inspect branch B documentation in the emitted chunk')
      for (const flag of [true, false]) {
        // Supply the flag at execution time, so neither branch can disappear
        // through constant folding during the fixture build.
        const module = await import(`data:text/javascript;base64,${Buffer.from(`const globalThis = { __catalogProjectionFlag: ${flag} };\n${entry.code}`).toString('base64')}`)
        assert.equal(module.meta.title, conditional && !flag ? 'B' : 'A')
        assert.equal(module.meta.usage, query ? '' : conditional && !flag ? markerB : markerA)
        assert.deepEqual(module.meta.props, [])
      }
    }
  }
})
