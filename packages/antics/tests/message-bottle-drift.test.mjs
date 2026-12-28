import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

test('the enabled note does not introduce a nested form or submit button', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'antics-bottle-'))
  try {
    const file = join(temp, 'render.cjs')
    const core = fileURLToPath(new URL('../src/core/index.ts', import.meta.url))
    await build({
      absWorkingDir: fileURLToPath(new URL('..', import.meta.url)),
      stdin: {
        contents: `
          import { renderToStaticMarkup } from 'react-dom/server'
          import { MessageBottleDrift } from './src/components/message-bottle-drift/index.tsx'
          export const markup = renderToStaticMarkup(
            <form><MessageBottleDrift note="Hello"><button type="submit">Host submit</button></MessageBottleDrift></form>,
          )
        `,
        sourcefile: 'render.tsx',
        resolveDir: fileURLToPath(new URL('..', import.meta.url)),
        loader: 'tsx',
      },
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node22',
      jsx: 'automatic',
      outfile: file,
      plugins: [{
        name: 'enable-scheduled-component',
        setup(plugin) {
          // Scheduling starts disabled during SSR. Render the enabled state
          // so the note's mounted markup is present, without a DOM dependency.
          plugin.onResolve({ filter: /^\.\.\/\.\.\/core$/ }, () => ({ path: 'enabled-core', namespace: 'test' }))
          plugin.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
            contents: `export * from ${JSON.stringify(core)}; export const useEnabled = () => true`,
            resolveDir: fileURLToPath(new URL('../src/core', import.meta.url)),
            loader: 'ts',
          }))
        },
      }],
    })
    const { default: { markup } } = await import(pathToFileURL(file).href)
    assert.match(markup, /Hello/)
    assert.equal((markup.match(/<form(?=[\s>])/g) ?? []).length, 1)
    assert.match(markup, /<button\b[^>]*type="button"[^>]*>Cast<\/button>/)
    assert.match(markup, /<button type="submit">Host submit<\/button>/)
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
})
