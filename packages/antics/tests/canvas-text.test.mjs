import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

test('canvas labels are readable, with empty status regions before the first turn', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'antics-text-'))
  try {
    const file = join(temp, 'render.cjs')
    const root = fileURLToPath(new URL('..', import.meta.url))
    const core = join(root, 'src/core/index.ts')
    await build({
      absWorkingDir: root,
      stdin: {
        contents: `
          import { renderToStaticMarkup as render } from 'react-dom/server'
          import { PriceTagSlasher } from './src/components/price-tag-slasher'
          import { OonjalSwingBadge } from './src/components/oonjal-swing-badge'
          import { TestDotMatrix } from './src/components/test-dot-matrix'
          import { BoBingDiceBowl } from './src/components/bo-bing-dice-bowl'
          import { DreidelSpinPicker } from './src/components/dreidel-spin-picker'

          const sample = (active) => render(<>
            <PriceTagSlasher active={active} was="$24" now="$12" label="Spring sale">Coat</PriceTagSlasher>
            <OonjalSwingBadge active={active} label="Just in">Shirts</OonjalSwingBadge>
            <BoBingDiceBowl active={active}>Throw</BoBingDiceBowl>
            <DreidelSpinPicker active={active} labels={['Oak', 'Elm', 'Ash', 'Yew']}>Spin</DreidelSpinPicker>
          </>)
          export const on = sample(true), off = sample(false)
          const tests = { total: 4, results: ['pass', 'fail', 'fail', 'fail'], names: ['Good', 'Paper', ' '] }
          export const run = render(<TestDotMatrix {...tests} />)
          export const done = render(<TestDotMatrix {...tests} done>Done</TestDotMatrix>)
        `,
        sourcefile: 'render.tsx',
        resolveDir: root,
        loader: 'tsx',
      },
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node22',
      jsx: 'automatic',
      outfile: file,
      plugins: [{
        // As in message-bottle-drift, simulate the post-mount schedule in SSR.
        name: 'mounted',
        setup(plugin) {
          plugin.onResolve({ filter: /^\.\.\/\.\.\/core$/ }, () => ({ path: 'core', namespace: 'test' }))
          plugin.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
            contents: `export * from ${JSON.stringify(core)}; export const useEnabled = ({ active = true }) => active`,
            resolveDir: root,
            loader: 'ts',
          }))
        },
      }],
    })
    const { default: { on, off, run, done } } = await import(pathToFileURL(file).href)
    assert.match(on, /Was \$24\. Now \$12\. Spring sale/)
    assert.match(on, /Just in/)
    assert.match(on, /4, 2, 6, 4, 1, 3.*Erju/)
    assert.match(on, /Oak/)
    assert.equal((on.match(/<span role="status"[^>]*><\/span>/g) ?? []).length, 2)
    assert.doesNotMatch(off, /Spring sale|Just in|Erju|Oak|role="status"/)
    assert.match(run, /aria-valuetext="4 of 4 tests, 3 failed"/)
    assert.match(run, /Paper, Test 3, Test 4/)
    assert.doesNotMatch(run, /Good/)
    assert.equal(done, 'Done')
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
})
