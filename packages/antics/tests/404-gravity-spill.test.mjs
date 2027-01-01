import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { transform } from 'esbuild'

const source = await readFile(new URL('../src/components/404-gravity-spill/index.tsx', import.meta.url), 'utf8')
const { code } = await transform(source, { loader: 'tsx', jsx: 'automatic', format: 'cjs' })

// Run the spill effect with a pinned link and one loose image, without a browser.
function mount(t, reduced = false) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const pieces = new Set()
  class Element {
    style = {}
    getBoundingClientRect() { return { left: 0, top: 0, width: 80, height: 30 } }
    matches(selector) { return selector.split(',').includes(this.tag) }
    cloneNode() { return { style: {}, remove() { pieces.delete(this) } } }
  }
  const link = Object.assign(new Element(), { tag: 'a' })
  const page = Object.assign(new Element(), {
    isConnected: true, childNodes: [link, Object.assign(new Element(), { tag: 'img' })],
  })
  const layer = { append: el => pieces.add(el) }
  const refs = []
  let index, effects, previous = []
  const mocks = {
    react: {
      useState: value => [value],
      useRef: current => refs[index++] ??= { current },
      useEffect: (effect, deps) => effects.push({ effect, deps }),
    },
    'react/jsx-runtime': { jsx: (_, props) => props, jsxs: (_, props) => props },
    '../../core': {
      useEnabled: () => true, useAnticCanvas: () => ({ wake() {} }),
      rand: () => 0, clamp: x => x,
    },
  }
  const module = {}
  runInNewContext(code, {
    module, require: id => mocks[id], Element, setTimeout, clearTimeout,
    matchMedia: () => ({ matches: reduced }),
  })
  const unmount = () => previous.forEach(entry => entry.cleanup?.())
  function render(spilled) {
    index = 0
    effects = []
    const { children } = module.exports.GravitySpill404({ spilled })
    children[0].ref.current = page
    children[1].ref.current = layer
    previous = effects.map((entry, i) => {
      const old = previous[i]
      if (old && entry.deps.every((dep, j) => dep === old.deps[j])) return old
      old?.cleanup?.()
      return { ...entry, cleanup: entry.effect() }
    })
  }
  render(true)
  render(false)
  return { render, unmount, page, link, pieces }
}

test('spilling again keeps the pinned link visible past the previous restore', t => {
  const { render, link, page, pieces } = mount(t)
  t.mock.timers.tick(140)
  render(true)
  t.mock.timers.tick(700)
  assert.equal(page.style.visibility, 'hidden')
  assert.equal(link.style.visibility, 'visible')
  assert.equal(pieces.size, 1)

  render(false)
  t.mock.timers.tick(699)
  assert.equal(pieces.size, 1)
  t.mock.timers.tick(1)
  assert.equal(pieces.size, 0)
  assert.equal(page.style.visibility, '')
  assert.equal(link.style.visibility, '')
})

test('unmount finishes a pending restore immediately', t => {
  const { unmount, pieces } = mount(t)
  unmount()
  assert.equal(pieces.size, 0)
})

test('reduced motion restores immediately', t => {
  const { page, pieces } = mount(t, true)
  assert.equal(page.style.visibility, '')
  assert.equal(pieces.size, 0)
})
