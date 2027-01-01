import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

// The components attach their browser listeners once, when enabled changes.
// They run their props through a small fake React runtime (with real hook order
// and dependency checks) so a later prop change can be checked without a DOM.
const runtime = `
let current = null

function slot() {
  const inst = current
  const i = inst.index++
  if (!(i in inst.hooks)) inst.hooks[i] = {}
  return inst.hooks[i]
}

export function useRef(initial) {
  const hook = slot()
  if (!('value' in hook)) hook.value = { current: initial }
  return hook.value
}

export function useState(initial) {
  const hook = slot()
  const inst = current
  if (!('value' in hook)) hook.value = typeof initial === 'function' ? initial() : initial
  if (!hook.set) hook.set = (next) => {
    const value = typeof next === 'function' ? next(hook.value) : next
    if (Object.is(value, hook.value)) return
    hook.value = value
    inst.dirty = true
  }
  return [hook.value, hook.set]
}

export function useEffect(fn, deps) {
  const hook = slot()
  const changed = !('deps' in hook) || !deps || !hook.deps || deps.length !== hook.deps.length || deps.some((d, i) => !Object.is(d, hook.deps[i]))
  if (changed) {
    hook.pending = fn
    hook.nextDeps = deps
  }
}

export const useLayoutEffect = useEffect

function makeStyle() {
  return {
    setProperty(key, value) { this[key] = value },
    removeProperty(key) { delete this[key] },
  }
}

class FakeElement {
  constructor(desc) {
    this.type = typeof desc.type === 'string' ? desc.type : desc.type?.name ?? 'component'
    this.props = desc.props ?? {}
    this.listeners = new Map()
    this.style = makeStyle()
    this.children = []
    this.dataset = {}
    this.attributes = {}
    this.animations = []
    this.rect = { left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100 }
  }
  get offsetWidth() { return this.rect.width }
  get offsetHeight() { return this.rect.height }
  get firstElementChild() { return this.children[0] ?? null }
  addEventListener(type, fn, options) {
    const capture = typeof options === 'boolean' ? options : !!options?.capture
    let list = this.listeners.get(type)
    if (!list) this.listeners.set(type, (list = []))
    if (!list.some((x) => x.fn === fn && x.capture === capture)) list.push({ fn, capture })
  }
  removeEventListener(type, fn, options) {
    const capture = typeof options === 'boolean' ? options : !!options?.capture
    const list = this.listeners.get(type)
    if (!list) return
    const index = list.findIndex((x) => x.fn === fn && x.capture === capture)
    if (index >= 0) list.splice(index, 1)
  }
  dispatch(type, event = {}) {
    const ev = {
      type,
      preventDefault() {},
      stopPropagation() {},
      target: this,
      currentTarget: this,
      ...event,
    }
    for (const { fn } of [...(this.listeners.get(type) ?? [])]) fn(ev)
  }
  getBoundingClientRect() { return this.rect }
  setPointerCapture() {}
  focus() {}
  blur() {}
  append() {}
  remove() {}
  cloneNode() { return new FakeElement({ type: this.type, props: {} }) }
  setAttribute(key, value) { this.attributes[key] = String(value) }
  removeAttribute(key) { delete this.attributes[key] }
  querySelector() { return this.children[0] ?? null }
  querySelectorAll() { return [] }
  closest() { return null }
  animate() {
    const animation = {
      onfinish: null,
      cancelled: false,
      finished: null,
      cancel() { this.cancelled = true },
      finish() { this.onfinish?.() },
    }
    animation.finished = Promise.resolve(animation)
    this.animations.push(animation)
    return animation
  }
}

function assignRefs(node, refs, configure) {
  if (Array.isArray(node)) {
    for (const child of node) assignRefs(child, refs, configure)
    return
  }
  if (!node || typeof node !== 'object') return
  for (const key of ['ref', 'hostRef']) {
    const ref = node.props?.[key]
    if (!ref || typeof ref !== 'object') continue
    if (!refs.has(ref)) {
      const element = new FakeElement(node)
      configure?.(element, node, ref)
      refs.set(ref, element)
    }
    ref.current = refs.get(ref)
  }
  assignRefs(node.props?.children, refs, configure)
}

export function __createHarness(Component, props, configure) {
  const instance = { props: { ...props }, hooks: [], index: 0, dirty: false, tree: null, refs: new WeakMap(), cleanups: [] }
  let mounted = false

  const render = () => {
    current = instance
    instance.index = 0
    instance.tree = Component(instance.props)
    assignRefs(instance.tree, instance.refs, configure)
    for (const hook of instance.hooks) {
      if (!hook.pending) continue
      const fn = hook.pending
      hook.pending = null
      if (hook.cleanup) {
        hook.cleanup()
        hook.cleanup = null
      }
      hook.deps = hook.nextDeps
      const cleanup = fn()
      if (typeof cleanup === 'function') hook.cleanup = cleanup
    }
    current = null
  }

  const flush = () => {
    mounted = true
    let rounds = 0
    do {
      instance.dirty = false
      render()
    } while (instance.dirty && ++rounds < 20)
  }

  flush()
  return {
    get tree() { return instance.tree },
    rerender(next = {}) {
      Object.assign(instance.props, next)
      flush()
    },
    flush,
    unmount() {
      if (!mounted) return
      mounted = false
      for (const hook of instance.hooks.reverse()) {
        hook.cleanup?.()
        hook.cleanup = null
      }
      current = null
    },
  }
}
`

const jsxRuntime = `
export function jsx(type, props) { return { type, props: props ?? {} } }
export const jsxs = jsx
export const Fragment = Symbol.for('antics.test.fragment')
`

const core = `
const canvas = {
  current: {
    style: {},
    addEventListener() {},
    removeEventListener() {},
    getBoundingClientRect() {
      return { left: 0, top: 0, right: 200, bottom: 100, width: 200, height: 100 }
    },
  },
}
export const TAU = Math.PI * 2
export const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
export const lerp = (a, b, t) => a + (b - a) * t
export const rand = (min, max) => (min + max) / 2
export const useEnabled = () => true
export const useReducedMotion = () => false
export const useAnticCanvas = () => ({ ref: canvas, wake() {} })
export const AnticHost = () => null
`

const press = `
export const isCovered = () => false
export const isPrimaryPress = () => true
`

const entry = `
import { __createHarness } from 'test-runtime'
export { __createHarness }
export { RubberSheetImage } from './src/components/rubber-sheet-image/index.tsx'
export { MonarchFlutterLanding } from './src/components/monarch-flutter-landing/index.tsx'
export { LanyardIdBadge } from './src/components/lanyard-id-badge/index.tsx'
export { PetRockPaperweight } from './src/components/pet-rock-paperweight/index.tsx'
export { CookieBannerJar } from './src/components/cookie-banner-jar/index.tsx'
export { ReceiptPrinterRoll } from './src/components/receipt-printer-roll/index.tsx'
`

const { outputFiles } = await build({
  absWorkingDir: fileURLToPath(new URL('..', import.meta.url)),
  stdin: {
    contents: entry,
    sourcefile: 'entry.tsx',
    resolveDir: fileURLToPath(new URL('..', import.meta.url)),
    loader: 'tsx',
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  jsx: 'automatic',
  write: false,
  plugins: [{
    name: 'antics-test-runtime',
    setup(plugin) {
      plugin.onResolve({ filter: /^(react|test-runtime)$/ }, () => ({ path: 'runtime', namespace: 'antics-test' }))
      plugin.onResolve({ filter: /^react\/jsx-runtime$/ }, () => ({ path: 'jsx-runtime', namespace: 'antics-test' }))
      plugin.onResolve({ filter: /^\.\.\/\.\.\/core$/ }, () => ({ path: 'core', namespace: 'antics-test' }))
      plugin.onResolve({ filter: /^\.\.\/\.\.\/core\/press$/ }, () => ({ path: 'press', namespace: 'antics-test' }))
      plugin.onLoad({ filter: /.*/, namespace: 'antics-test' }, (args) => {
        const contents = { runtime, 'jsx-runtime': jsxRuntime, core, press }[args.path]
        return { contents, loader: 'js' }
      })
    },
  }],
})
const lib = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))

class FakeWindow {
  constructor() {
    this.listeners = new Map()
    this.setTimeout = (...args) => setTimeout(...args)
    this.clearTimeout = (...args) => clearTimeout(...args)
  }
  addEventListener(type, fn) {
    let list = this.listeners.get(type)
    if (!list) this.listeners.set(type, (list = []))
    if (!list.includes(fn)) list.push(fn)
  }
  removeEventListener(type, fn) {
    const list = this.listeners.get(type)
    if (!list) return
    const index = list.indexOf(fn)
    if (index >= 0) list.splice(index, 1)
  }
  dispatch(type, event = {}) {
    const ev = { type, preventDefault() {}, stopPropagation() {}, ...event }
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn(ev)
  }
}

const setup = (t) => {
  const window = new FakeWindow()
  const previous = { window: globalThis.window, document: globalThis.document, ResizeObserver: globalThis.ResizeObserver, getComputedStyle: globalThis.getComputedStyle, requestAnimationFrame: globalThis.requestAnimationFrame, cancelAnimationFrame: globalThis.cancelAnimationFrame }
  globalThis.window = window
  globalThis.document = { activeElement: null, documentElement: { style: {} } }
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  }
  globalThis.getComputedStyle = () => ({ transform: 'none', opacity: '1' })
  globalThis.requestAnimationFrame = () => 1
  globalThis.cancelAnimationFrame = () => {}
  return {
    window,
    restore() {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete globalThis[key]
        else globalThis[key] = value
      }
    },
  }
}

const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height })

const find = (node, predicate) => {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = find(child, predicate)
      if (found) return found
    }
    return null
  }
  if (!node || typeof node !== 'object') return null
  if (predicate(node)) return node
  return find(node.props?.children, predicate)
}

test('RubberSheetImage calls the latest onSnap after a prop change', () => {
  const dom = setup()
  let img = null
  let oldCalls = 0
  let newCalls = 0
  const harness = lib.__createHarness(lib.RubberSheetImage, { src: 'photo.jpg', alt: 'photo', onSnap: () => oldCalls++ }, (element, node) => {
    if (node.type === 'img') {
      img = element
      element.rect = rect(0, 0, 100, 100)
    }
  })
  harness.rerender({ onSnap: () => newCalls++ })
  img.dispatch('pointerdown', { button: 0, pointerId: 1, clientX: 0, clientY: 0 })
  dom.window.dispatch('pointermove', { pointerId: 1, clientX: 40, clientY: 0 })
  dom.window.dispatch('pointerup', { pointerId: 1, clientX: 40, clientY: 0 })
  assert.equal(newCalls, 1)
  assert.equal(oldCalls, 0)
  harness.unmount()
  dom.restore()
})

test('MonarchFlutterLanding calls the latest onRelease after a prop change', () => {
  const dom = setup()
  let host = null
  let oldCalls = 0
  let newCalls = 0
  const harness = lib.__createHarness(lib.MonarchFlutterLanding, { children: 'form', onRelease: () => oldCalls++ }, (element, node) => {
    if (node.props?.hostRef) {
      host = element
      element.rect = rect(0, 0, 100, 100)
    }
  })
  harness.rerender({ onRelease: () => newCalls++ })
  dom.window.dispatch('pointerdown', { target: host, clientX: 50, clientY: 50, button: 0, pointerType: 'mouse', ctrlKey: false })
  dom.window.dispatch('pointerup')
  assert.equal(newCalls, 1)
  assert.equal(oldCalls, 0)
  harness.unmount()
  dom.restore()
})

test('LanyardIdBadge calls the latest onFlip after a prop change', () => {
  const dom = setup()
  let card = null
  let oldCalls = 0
  let newCalls = 0
  const child = () => ({ inert: false, closest: () => null, style: {} })
  const harness = lib.__createHarness(lib.LanyardIdBadge, { onFlip: () => oldCalls++ }, (element, node) => {
    if (node.props?.role === 'group') {
      card = element
      element.rect = rect(0, 0, 180, 300)
      element.children = [child(), child()]
    }
  })
  harness.rerender({ onFlip: (side) => { assert.equal(side, 'back'); newCalls++ } })
  card.dispatch('pointerdown', { button: 0, pointerId: 1, clientX: 50, clientY: 50, target: child() })
  dom.window.dispatch('pointerup', { type: 'pointerup', target: child() })
  assert.equal(newCalls, 1)
  assert.equal(oldCalls, 0)
  harness.unmount()
  dom.restore()
})


test('PetRockPaperweight calls the latest onPlace after a prop change', () => {
  const dom = setup()
  let host = null
  let rock = null
  let oldCalls = 0
  let newCalls = 0
  const card = {
    style: {},
    offsetWidth: 80,
    offsetHeight: 80,
    getBoundingClientRect: () => rect(280, 180, 80, 80),
    setAttribute() {},
    removeAttribute() {},
  }
  const harness = lib.__createHarness(lib.PetRockPaperweight, { children: 'cards', onPlace: () => oldCalls++ }, (element, node) => {
    if (node.props?.role === 'button') {
      rock = element
      element.children = [{ style: {}, animate() {} }]
    } else if (node.props?.['data-antic'] !== undefined) {
      host = element
      element.rect = rect(0, 0, 400, 300)
    } else if (node.props?.ref) {
      if (node.props['aria-hidden'] === 'true') element.rect = rect(100, 20, 20, 20)
      else {
        element.rect = rect(0, 0, 400, 300)
        element.querySelectorAll = (selector) => selector === '[data-paper]' ? [card] : []
      }
    }
  })
  harness.rerender({ onPlace: () => newCalls++ })
  rock.props.onPointerDown({ button: 0, preventDefault() {}, currentTarget: rock, clientX: 110, clientY: 13 })
  dom.window.dispatch('pointermove', { clientX: 300, clientY: 200 })
  dom.window.dispatch('pointerup')
  assert.equal(newCalls, 1)
  assert.equal(oldCalls, 0)
  harness.unmount()
  dom.restore()
})

test('CookieBannerJar calls the latest onClosed after a prop change', async () => {
  const dom = setup()
  let card = null
  let oldCalls = 0
  let newCalls = 0
  let pendingTimer = null
  dom.window.setTimeout = (fn) => {
    pendingTimer = fn
    return 0
  }
  dom.window.clearTimeout = () => {}
  const harness = lib.__createHarness(lib.CookieBannerJar, { onClosed: () => oldCalls++ }, (element, node) => {
    if (node.type === 'div' && node.props?.ref) {
      card = element
      element.rect = rect(0, 0, 300, 200)
    }
  })
  const accept = find(harness.tree, (node) => node.type === 'button' && node.props?.children === 'Accept')
  accept.props.onClick()
  harness.flush()
  harness.rerender({ onClosed: () => newCalls++ })
  assert.equal(typeof pendingTimer, 'function')
  pendingTimer()
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(newCalls, 1)
  assert.equal(oldCalls, 0)
  assert.ok(card)
  harness.unmount()
  dom.restore()
})

test('ReceiptPrinterRoll calls the latest onTear after a prop change', () => {
  const dom = setup()
  let sheet = null
  let body = null
  let oldCalls = 0
  let newCalls = 0
  let pendingTimer = null
  const originalSetTimeout = globalThis.setTimeout
  const originalClearTimeout = globalThis.clearTimeout
  globalThis.setTimeout = (fn) => {
    pendingTimer = fn
    return 0
  }
  globalThis.clearTimeout = () => {}
  const harness = lib.__createHarness(lib.ReceiptPrinterRoll, { children: 'pay', trigger: 0, dismissAfter: 10, onTear: () => oldCalls++ }, (element, node) => {
    if (node.props?.['data-antic'] !== undefined) element.rect = rect(0, 0, 200, 100)
    else if (node.props?.role === 'button') {
      body = element
      element.rect = rect(26, 100, 148, 200)
    } else if (node.props?.ref) sheet = element
  })
  harness.rerender({ trigger: 1 })
  assert.ok(sheet)
  const feed = sheet.animations[0]
  assert.ok(feed)
  feed.onfinish()
  harness.flush()
  assert.equal(typeof pendingTimer, 'function')
  harness.rerender({ onTear: () => newCalls++ })
  pendingTimer()
  assert.equal(newCalls, 1)
  assert.equal(oldCalls, 0)
  assert.ok(body)
  harness.unmount()
  dom.restore()
  globalThis.setTimeout = originalSetTimeout
  globalThis.clearTimeout = originalClearTimeout
})
