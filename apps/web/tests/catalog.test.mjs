import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build, loadConfigFromFile } from 'vite'
import { gzipSync } from 'node:zlib'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { baselineArchive } from './baseline-archive.mjs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

// Run from the repository root: node --test apps/web/tests/catalog.test.mjs
// Inspect actual module membership, rather than filenames or minified strings.
test('initial website graph contains catalogue metadata and defers full docs', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const configFile = fileURLToPath(new URL('../vite.config.ts', import.meta.url))
  const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, configFile, root)
  assert.ok(loaded, 'Website configuration must load')
  const marker = 'catalog-regression-page-only-usage-7e91'
  const fixture = {
    name: 'catalog-composition-regression',
    enforce: 'pre',
    transform(code, id) {
      if (!/\/snow-pile\/meta\.ts(?:\?|$)/.test(id)) return
      assert.match(code, /export const meta\s*:/)
      // Exercise a typed constant, spread composition, and an identifier export
      // together, without changing library source on disk.
      const fields = code.replace(/export const meta\s*:/, 'const catalogRegressionOriginal:')
      return {
        code: `${fields}\nconst catalogRegressionSource: AnticMeta = { ...catalogRegressionOriginal, usage: 'Snow Pile derived catalogue title 7e91' }\nconst catalogRegressionFields: AnticMeta = { ...catalogRegressionSource }\nconst catalogRegressionComposed: AnticMeta = { ...catalogRegressionFields, title: catalogRegressionFields.usage, usage: ${JSON.stringify(marker)} }\nexport const meta: AnticMeta = catalogRegressionComposed\n`,
        map: null,
      }
    },
  }
  const options = {
    ...loaded.config,
    root,
    configFile: false,
    plugins: [fixture, ...loaded.config.plugins],
    build: { ...loaded.config.build, write: false, sourcemap: false },
    logLevel: 'error',
  }
  const result = await build(options)
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((item) => item.output)
  const chunks = new Map(outputs.filter((item) => item.type === 'chunk').map((chunk) => [chunk.fileName, chunk]))
  const initial = new Set()
  function visit(name) {
    if (initial.has(name)) return
    const chunk = chunks.get(name)
    assert.ok(chunk, `Missing static chunk ${name}`)
    initial.add(name)
    chunk.imports.forEach(visit)
  }
  for (const chunk of chunks.values()) if (chunk.isEntry) visit(chunk.fileName)
  const metadata = /\/components\/[^/]+\/meta\.ts(?:\?|$)/
  const isCatalog = (id) => id.includes('?') && new URLSearchParams(id.slice(id.indexOf('?') + 1)).has('catalog')
  const eagerIds = [...initial].flatMap((name) => Object.keys(chunks.get(name).modules))
  const eagerMeta = eagerIds.filter((id) => metadata.test(id))
  assert.ok(eagerMeta.length > 0, 'Expected eager catalogue metadata')
  assert.ok(eagerMeta.every(isCatalog), 'Full metadata must not be statically reachable from the entry')
  const lazyMeta = [...chunks.values()]
    .filter((chunk) => !initial.has(chunk.fileName))
    .flatMap((chunk) => Object.keys(chunk.modules))
    .filter((id) => metadata.test(id) && !isCatalog(id))
  assert.ok(lazyMeta.length > 0, 'Expected deferred full documentation')
  assert.equal(new Set(lazyMeta.map((id) => id.split('?')[0])).size,
    new Set(eagerMeta.map((id) => id.split('?')[0])).size,
    'Every catalogue entry must retain its full documentation')

  const initialCode = [...initial].map((name) => chunks.get(name).code).join('\n')
  const deferredCode = [...chunks.values()].filter((chunk) => !initial.has(chunk.fileName)).map((chunk) => chunk.code).join('\n')
  assert.ok(initialCode.includes(marker),
    'Composed regression metadata retains its original literals; only direct terminal objects are optimized')
  assert.ok(deferredCode.includes(marker), 'Page-only usage must remain in deferred JavaScript')
  assert.ok(initialCode.includes('Snow Pile derived catalogue title 7e91'),
    'The derived title used by catalogue search must survive projection')

  // Measure unmodified source trees, without the regression fixture. Normal
  // checkouts archive the recorded Git base; synthetic runners supply a
  // verified upstream archive instead.
  const base = 'eaecc2e7f4da1cf811e5a0e004d888ce836c9603'
  const repository = resolve(root, '../..')
  const temporary = mkdtempSync(join(tmpdir(), 'antics-catalog-base-'))
  let baseline
  let staged
  try {
    const archive = baselineArchive(repository, base)
    execFileSync('tar', ['-x', '-C', temporary], { input: archive })
    symlinkSync(join(repository, 'node_modules'), join(temporary, 'node_modules'), 'dir')
    const baseRoot = join(temporary, 'apps/web')
    baseline = await build({
      root: baseRoot,
      configFile: join(baseRoot, 'vite.config.ts'),
      mode: 'production',
      build: { write: false, sourcemap: false },
    })
    staged = await build({
      root,
      configFile,
      mode: 'production',
      build: { write: false, sourcemap: false },
    })
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
  function measure(result) {
    const output = (Array.isArray(result) ? result : [result]).flatMap((item) => item.output)
    const js = new Map(output.filter((item) => item.type === 'chunk').map((chunk) => [chunk.fileName, chunk]))
    const names = new Set()
    function collect(name) {
      if (names.has(name)) return
      const chunk = js.get(name)
      assert.ok(chunk, `Missing static chunk ${name}`)
      names.add(name)
      chunk.imports.forEach(collect)
    }
    for (const chunk of js.values()) if (chunk.isEntry) collect(chunk.fileName)
    const sizes = [...names].map((name) => {
      const code = js.get(name).code
      return { file: name, raw: Buffer.byteLength(code), gzip: gzipSync(code).length }
    })
    return {
      files: sizes,
      raw: sizes.reduce((total, size) => total + size.raw, 0),
      gzip: sizes.reduce((total, size) => total + size.gzip, 0),
      oversized: [...js.values()].filter((chunk) => Buffer.byteLength(chunk.code) > 500000).map((chunk) => ({
        file: chunk.fileName,
        raw: Buffer.byteLength(chunk.code),
        initial: names.has(chunk.fileName),
      })),
    }
  }
  const before = measure(baseline)
  const after = measure(staged)
  console.log(JSON.stringify({ base, initialJavaScript: { before, after } }))
  assert.ok(after.raw < before.raw, 'Initial raw JavaScript must shrink against the actual base')
  assert.ok(after.gzip < before.gzip, 'Initial gzipped JavaScript must shrink against the actual base')
})
