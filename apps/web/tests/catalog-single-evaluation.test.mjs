import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build, loadConfigFromFile } from 'vite'

// Run: node --test apps/web/tests/catalog-single-evaluation.test.mjs
for (const sharedDescription of [true, false]) {
test(`catalogue evaluates spread fields once with ${sharedDescription ? 'a shared' : 'a literal'} description and defers page text`, async () => {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const configFile = fileURLToPath(new URL('../vite.config.ts', import.meta.url))
  const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, configFile, root)
  assert.ok(loaded)
  const catalog = loaded.config.plugins.flat(Infinity).find((plugin) => plugin?.name === 'component-catalog')
  assert.ok(catalog)
  const id = '/components/catalog-single-evaluation/meta.ts?catalog'
  const marker = 'catalog-single-evaluation-page-only-94af'
  const result = await build({
    root,
    configFile: false,
    logLevel: 'error',
    plugins: [{
      name: 'catalog-counter-fixture',
      resolveId(source) { if (source === id) return id },
      load(source) {
        if (source !== id) return
        return `
          let calls = 0
          function nextTitle() { return 'Title ' + ++calls }
          const fields = { title: nextTitle(), usage: ${JSON.stringify(marker)} }
          export const meta = {
            ...fields,
            description: ${sharedDescription ? 'fields.title' : JSON.stringify('Literal description')},
            props: [],
            tryIt: ${JSON.stringify(marker)},
            reducedMotion: ${JSON.stringify(marker)}
          }
          export function evaluationCount() { return calls }
        `
      },
    }, catalog],
    build: {
      write: false,
      minify: false,
      lib: { entry: id, formats: ['es'], fileName: 'fixture' },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((item) => item.output)
  const entry = outputs.find((item) => item.type === 'chunk' && item.isEntry)
  assert.ok(entry)
  assert.ok(entry.code.includes(marker), 'Composed metadata retains literals to preserve its original evaluation')
  const fixture = await import(`data:text/javascript;base64,${Buffer.from(entry.code).toString('base64')}`)
  assert.equal(fixture.evaluationCount(), 1)
  assert.equal(fixture.meta.title, 'Title 1')
  assert.equal(fixture.meta.description, sharedDescription ? 'Title 1' : 'Literal description')
  assert.equal(fixture.meta.usage, '')
  assert.deepEqual(fixture.meta.props, [])

  // The same source without the catalogue query must retain its page text.
  const detailId = id.replace('?catalog', '')
  const detailResult = await build({
    root,
    configFile: false,
    logLevel: 'error',
    plugins: [{
      name: 'catalog-detail-fixture',
      resolveId(source) { if (source === detailId) return detailId },
      load(source) {
        if (source !== detailId) return
        return `
          let calls = 0
          function nextTitle() { return 'Title ' + ++calls }
          const fields = { title: nextTitle(), usage: ${JSON.stringify(marker)} }
          export const meta = { ...fields, description: fields.title }
          export function evaluationCount() { return calls }
        `
      },
    }, catalog],
    build: {
      write: false,
      minify: false,
      lib: { entry: detailId, formats: ['es'], fileName: 'detail-fixture' },
    },
  })
  const detailOutputs = (Array.isArray(detailResult) ? detailResult : [detailResult]).flatMap((item) => item.output)
  const detailEntry = detailOutputs.find((item) => item.type === 'chunk' && item.isEntry)
  assert.ok(detailEntry)
  assert.ok(detailEntry.code.includes(marker), 'Page-only text must remain in detail JavaScript')
  const detail = await import(`data:text/javascript;base64,${Buffer.from(detailEntry.code).toString('base64')}`)
  assert.equal(detail.meta.usage, marker)
  assert.equal(detail.evaluationCount(), 1)
})
}
