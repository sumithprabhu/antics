import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

// The shared entry exports TS and TSX. Bundle it with the already installed
// esbuild and React, so this test runs before the package build and needs no DOM.
const load = async (file) => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL(`../src/core/${file}`, import.meta.url))],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    jsx: 'automatic',
    write: false,
  })
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))
}
const { inWindow, HeightMap, clamp, lerp, onNewDay } = await load('index.ts')
const { isPrimaryPress } = await load('press.ts')

const date = (month, day) => new Date(2026, month - 1, day, 12)

test('only the main mouse button, a touch or a pen tip starts a press', () => {
  for (const pointerType of ['mouse', 'touch', 'pen']) {
    assert.equal(isPrimaryPress({ pointerType, button: 0, ctrlKey: false }), true)
  }
  for (const button of [1, 2, 3, 4]) {
    assert.equal(isPrimaryPress({ pointerType: 'mouse', button, ctrlKey: false }), false)
  }
  assert.equal(isPrimaryPress({ pointerType: 'pen', button: 2, ctrlKey: false }), false)
})

test('Control-click opens the context menu on macOS', (t) => {
  const click = { pointerType: 'mouse', button: 0, ctrlKey: true }
  let platform = 'MacIntel'
  t.mock.getter(navigator, 'platform', () => platform)
  assert.equal(isPrimaryPress(click), false)
  assert.equal(isPrimaryPress({ ...click, pointerType: 'touch' }), true)
  platform = 'Win32'
  assert.equal(isPrimaryPress(click), true)
})

test('inWindow includes both ends of a normal yearly window', () => {
  for (const [month, day, expected] of [
    [3, 9, false], [3, 10, true], [3, 15, true], [3, 20, true], [3, 21, false],
  ]) {
    assert.equal(inWindow('03-10', '03-20', date(month, day)), expected)
  }
})

test('inWindow includes both ends across new year', () => {
  for (const [month, day, expected] of [
    [12, 19, false], [12, 20, true], [12, 31, true], [1, 1, true],
    [1, 5, true], [1, 6, false], [6, 15, false],
  ]) {
    assert.equal(inWindow('12-20', '01-05', date(month, day)), expected)
  }
})

test('inWindow handles a single day and an absent window', () => {
  assert.equal(inWindow('05-17', '05-17', date(5, 16)), false)
  assert.equal(inWindow('05-17', '05-17', date(5, 17)), true)
  assert.equal(inWindow('05-17', '05-17', date(5, 18)), false)
  assert.equal(inWindow(undefined, undefined, date(5, 18)), true)
  assert.equal(inWindow('05-17', undefined, date(5, 18)), true)
  assert.equal(inWindow(undefined, '05-17', date(5, 18)), true)
})

test('inWindow accepts one-digit days and rejects invalid date separators', () => {
  assert.equal(inWindow('12-5', '12-31', date(12, 4)), false)
  assert.equal(inWindow('12-5', '12-31', date(12, 5)), true)
  assert.equal(inWindow('12/15', '12-31', date(12, 15)), false)
  assert.equal(inWindow('12-05', '12/31', date(12, 15)), false)
})

test('HeightMap add spreads a pile but caps every cell', () => {
  const map = new HeightMap(40, 4)
  assert.equal(map.at(20), 0)
  map.add(20, 3, 5)
  assert.equal(map.at(20), 3)
  assert.ok(map.at(16) > 0)
  assert.ok(map.at(16) < 3)
  assert.equal(map.at(0), 0)
  for (let i = 0; i < 8; i++) map.add(20, 3, 5)
  assert.equal(map.at(20), 5)
  assert.ok([...map.h].every((height) => height >= 0 && height <= 5))
})

test('HeightMap take returns the actual amount removed without touching distant cells', () => {
  const map = new HeightMap(40, 4)
  map.add(20, 6, 10)
  map.add(0, 6, 10)
  const sum = () => [...map.h].reduce((total, height) => total + height, 0)
  const before = sum()
  const distant = map.at(0)
  const removed = map.take(20, 8, 0.5)
  assert.ok(removed > 0)
  // Float32 storage rounds the remaining heights independently.
  assert.ok(Math.abs(before - sum() - removed) < 1e-5)
  assert.equal(map.at(0), distant)
  assert.ok([...map.h].every((height) => height >= 0))
  const empty = new HeightMap(40)
  assert.equal(empty.take(20, 8), 0)
})

test('clamp keeps values inside inclusive bounds', () => {
  assert.equal(clamp(-5, -2, 4), -2)
  assert.equal(clamp(-2, -2, 4), -2)
  assert.equal(clamp(1, -2, 4), 1)
  assert.equal(clamp(4, -2, 4), 4)
  assert.equal(clamp(8, -2, 4), 4)
})

test('lerp interpolates both ascending and descending ranges', () => {
  assert.equal(lerp(2, 10, 0), 2)
  assert.equal(lerp(2, 10, 0.25), 4)
  assert.equal(lerp(2, 10, 1), 10)
  assert.equal(lerp(10, 2, 0.25), 8)
})

test('onNewDay runs at once, at local midnight and when the tab comes back', (t) => {
  const page = Object.assign(new EventTarget(), { hidden: false })
  globalThis.document = page
  globalThis.window = globalThis
  t.after(() => {
    delete globalThis.document
    delete globalThis.window
  })
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: new Date(2026, 11, 4, 23, 59) })
  const seen = []
  const stop = onNewDay(() => seen.push(new Date().getDate()))
  assert.deepEqual(seen, [4])
  t.mock.timers.tick(59_999)
  assert.deepEqual(seen, [4])
  t.mock.timers.tick(1)
  assert.deepEqual(seen, [4, 5])

  page.hidden = true
  page.dispatchEvent(new Event('visibilitychange'))
  assert.deepEqual(seen, [4, 5])
  page.hidden = false
  page.dispatchEvent(new Event('visibilitychange'))
  assert.deepEqual(seen, [4, 5, 5])
  t.mock.timers.tick(864e5)
  assert.deepEqual(seen, [4, 5, 5, 6])

  stop()
  page.dispatchEvent(new Event('visibilitychange'))
  t.mock.timers.tick(864e5)
  assert.deepEqual(seen, [4, 5, 5, 6])
})
