import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build, loadConfigFromFile } from 'vite'

// Run from the repository root:
// node --test apps/web/tests/catalog*.test.mjs
test('later metadata assignments finish before catalogue projection', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const configFile = fileURLToPath(new URL('../vite.config.ts', import.meta.url))
  const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, configFile, root)
  assert.ok(loaded)
  const catalog = loaded.config.plugins.flat(Infinity).find((plugin) => plugin?.name === 'component-catalog')
  assert.ok(catalog)
  const assignments = [
    'meta.title = meta.usage',
    'const alias = meta; alias.title = alias.usage',
    'finish()',
    'same-declaration',
  ]
  for (const [index, assignment] of assignments.entries()) {
    for (const query of ['?catalog', '']) {
      const id = `/components/catalog-later-assignment-${index}/meta.ts${query}`
      const result = await build({
        root,
        configFile: false,
        logLevel: 'error',
        plugins: [{
          name: 'catalog-later-assignment-fixture',
          resolveId(source) { if (source === id) return id },
          load(source) {
            if (source !== id) return
            return `
              function finish() { meta.title = meta.usage }
              export const meta = {
                title: 'Draft', usage: 'Snowball', props: [],
                tryIt: 'Roll snow', reducedMotion: 'Still snow'
              }, sibling = 'retained'${assignment === 'same-declaration' ? ', finalTitle = (meta.title = meta.usage)' : ''}
              ${assignment === 'same-declaration' ? '' : assignment}
            `
          },
        }, catalog],
        build: {
          write: false,
          minify: false,
          lib: { entry: id, formats: ['es'], fileName: 'later-assignment-fixture' },
        },
      })
      const outputs = (Array.isArray(result) ? result : [result]).flatMap((item) => item.output)
      const entry = outputs.find((item) => item.type === 'chunk' && item.isEntry)
      assert.ok(entry)
      const fixture = await import(`data:text/javascript;base64,${Buffer.from(entry.code).toString('base64')}`)
      const label = `${query || 'detail'}: ${assignment}`
      assert.equal(fixture.meta.title, 'Snowball', label)
      assert.equal(fixture.meta.usage, query ? '' : 'Snowball', label)
      assert.equal(fixture.meta.tryIt, query ? '' : 'Roll snow', label)
      assert.equal(fixture.meta.reducedMotion, query ? '' : 'Still snow', label)
      assert.deepEqual(fixture.meta.props, [], label)
      assert.equal(fixture.sibling, 'retained', label)
      if (assignment === 'same-declaration') {
        assert.equal(fixture.finalTitle, 'Snowball', label)
      }
    }
  }
})
