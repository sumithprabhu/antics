import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const W = 400

/** A canvas context, or anything else, that accepts every call. */
const anything = new Proxy(() => anything, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : anything), set: () => true })

class Node extends EventTarget {
  style = {}
  getBoundingClientRect = () => ({ left: 0, top: 0, width: W, height: W })
  getContext = () => anything
  setPointerCapture() {}
}

/** Renders a component once, without a browser. Gives its elements, its `draw`, and a way to send events to the page. */
async function render(t, slug, name, props) {
  const { outputFiles } = await build({
    absWorkingDir: root,
    entryPoints: [`src/components/${slug}/index.tsx`],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    jsx: 'automatic',
    write: false,
    external: ['react/jsx-runtime'],
    plugins: [{
      name: 'run-once',
      setup(plugin) {
        plugin.onResolve({ filter: /^react$/ }, () => ({ path: 'react', namespace: 'test' }))
        plugin.onResolve({ filter: /^\.\.\/\.\.\/core$/ }, () => ({ path: 'core', namespace: 'test' }))
        plugin.onLoad({ filter: /^react$/, namespace: 'test' }, () => ({
          contents: `
            exports.useRef = (current) => ({ current })
            exports.useState = (value) => [value, () => {}]
            exports.useEffect = (run) => void globalThis.run.effects.push(run)
          `,
        }))
        plugin.onLoad({ filter: /^core$/, namespace: 'test' }, () => ({
          contents: `
            export * from ${JSON.stringify(`${root}src/core/index.ts`)}
            export const useEnabled = () => true
            export const useAnticCanvas = (draw) => ({ ref: (globalThis.run.draw = draw, { current: globalThis.run.canvas }), wake() {} })
          `,
          resolveDir: root,
        }))
      },
    }],
  })
  const page = new Node()
  const run = { effects: [], draw: null, canvas: new Node() }
  const globals = {
    run,
    window: globalThis,
    document: { documentElement: page, createElement: () => new Node() },
    addEventListener: page.addEventListener.bind(page),
    removeEventListener: page.removeEventListener.bind(page),
  }
  const before = Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)])
  t.after(() => before.forEach(([key, own]) => (own ? Object.defineProperty(globalThis, key, own) : delete globalThis[key])))
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true })

  const module = { exports: {} }
  new Function('module', 'exports', 'require', outputFiles[0].text)(module, module.exports, createRequire(import.meta.url))
  const elements = []
  const visit = (element) => {
    if (Array.isArray(element)) return element.forEach(visit)
    if (!element?.type) return
    if (typeof element.type === 'function') return visit(element.type(element.props))
    const { ref, children } = element.props
    if (ref && !ref.current) ref.current = new Node()
    elements.push(element.props)
    visit(children)
  }
  visit({ type: module.exports[name], props })
  for (const effect of run.effects) effect()

  const pointer = { x: -1e4, y: -1e4, vx: 0, vy: 0, down: false, inside: false }
  const frame = (change) => run.draw({ ctx: anything, canvas: run.canvas, w: W, h: W, dt: 0.016, t: 0, pointer: Object.assign(pointer, change), reduced: false })
  /** Sends one event. True means that the page may not scroll. */
  const send = (type, x = 0, y = 0, target = page, fingers = 1) => {
    const at = { clientX: x, clientY: y }
    const event = Object.assign(new Event(type, { cancelable: true }), { ...at, button: 0 }, type.startsWith('touch') && { touches: Array(fingers).fill(at) })
    target.dispatchEvent(event)
    return event.defaultPrevented
  }
  frame()
  return { elements, frame, send, page }
}

test('a swipe over Browse Lazy Susan scrolls the page, and picks or turns nothing', async (t) => {
  const picks = []
  const { elements, frame } = await render(t, 'browse-lazy-susan', 'BrowseLazySusan', { onPick: (item) => picks.push(item.label) })
  const table = elements.find((props) => props.role === 'group')
  assert.equal(table.style.touchAction, 'pan-y')
  const rest = () => { for (let i = 0; i < 600; i++) frame() }
  const press = (x, y) => {
    table.onPointerDown({ button: 0, clientX: x, clientY: y, pointerId: 1, currentTarget: new Node() })
    frame({ x, y, down: true })
  }
  rest()
  assert.deepEqual(picks, ['Bread'])

  // the middle of the table is at 200, 289: first its back, then its left side
  for (const [x, y] of [[200, 250], [60, 289]]) {
    press(x, y)
    frame({ x, y: y - 36 })
    table.onPointerCancel()
    table.onLostPointerCapture()
    rest()
    assert.deepEqual(picks, ['Bread'], `a swipe that began at ${x}, ${y}`)
  }

  press(200, 250)
  table.onLostPointerCapture()
  rest()
  assert.equal(picks.length, 2, 'a tap still brings the dish at the back to the front')
})

test('Tide Wash Footer keeps the page still only while a finger holds a shell', async (t) => {
  const { elements, send, page } = await render(t, 'tide-wash-footer', 'TideWashFooter', { shells: 1 })
  assert.equal(elements[0].style.touchAction, 'pan-y')
  const seen = {}
  for (let y = 6; y < 190; y += 4) {
    for (let x = 4; x < W; x += 4) {
      send('pointermove', x, y)
      const { cursor } = page.style
      assert.equal(send('touchstart', x, y), cursor === 'grab', `${cursor} at ${x}, ${y}`)
      assert.equal(send('mousedown', x, y), true, 'a mouse still selects no text')
      seen[cursor] = true
    }
  }
  assert.deepEqual(Object.keys(seen).sort(), ['crosshair', 'grab', 'pointer'])
})

test('Meteor Shower Streaks scrolls up and down, and throws sideways', async (t) => {
  const wishes = []
  const { frame, send } = await render(t, 'meteor-shower-streaks', 'MeteorShowerStreaks', { rate: 0, onWish: (n) => wishes.push(n) })
  const [x, y] = [300, 60]
  assert.equal(send('touchstart', x, y), false)
  assert.equal(send('touchmove', x + 2, y - 20), false, 'up')
  assert.equal(send('touchmove', x + 90, y - 20), false, 'it stays a scroll')
  assert.equal(send('touchstart', x, y), false)
  assert.equal(send('touchmove', x + 20, y - 2), true, 'sideways')
  assert.equal(send('touchmove', x + 20, y - 90), true, 'it stays a throw')
  assert.equal(send('touchstart', x, 350), false)
  assert.equal(send('touchmove', x + 20, 350), false, 'below the sky')
  assert.equal(send('touchstart', x, y), false)
  assert.equal(send('touchmove', x + 20, y, undefined, 2), false, 'two fingers zoom')
  assert.equal(send('touchstart', 133, 217), true, 'a rock')
  assert.equal(send('mousedown', x, y), true, 'a mouse still selects no text')

  frame({ x, y, down: true })
  send('pointercancel')
  frame({ down: false })
  assert.deepEqual(wishes, [], 'a scroll is no wish')
  frame({ x, y, down: true })
  frame({ down: false })
  assert.deepEqual(wishes, [1], 'a tap is one')
})

test('Agent Step Marble Run keeps the page still only while a finger holds a marble', async (t) => {
  const { elements, send } = await render(t, 'agent-step-marble-run', 'AgentStepMarbleRun', { steps: ['a', 'b', 'c'], current: 1 })
  const host = elements.find((props) => 'data-antic' in props)
  assert.equal(host.style.touchAction, 'pan-y')
  const touch = (x, y) => {
    send('pointerdown', x, y, host.ref.current)
    return send('touchstart', x, y, host.ref.current)
  }
  assert.equal(touch(200, 20), false, 'nothing there')
  assert.equal(touch(100, 43), false, 'a rail')
  assert.equal(touch(190, 186), true, 'the marble in the tray')
})
