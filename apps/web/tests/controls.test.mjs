import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { runnerImport } from 'vite'

const controls = fileURLToPath(new URL('../src/controls.ts', import.meta.url))
const { withProps } = (await runnerImport(controls, { configFile: false })).module

test('custom labels keep apostrophes and commas in the usage example', () => {
  const usage = "<DaisyPetalDecider labels={['Yes', 'No']} />"
  const labels = ["Don't know", 'a,b']
  assert.equal(withProps(usage, 'DaisyPetalDecider', { labels }), `<DaisyPetalDecider labels={["Don't know", 'a,b']} />`)
})

test('nested props preserve punctuation in keys and escaped text in values', () => {
  const data = { "a,b's": ['"好"\\n', 2, true, null] }
  assert.equal(withProps('<Demo />', 'Demo', { data }), `<Demo data={{"a,b's":['"好"\\\\n', 2, true, null]}} />`)
})
