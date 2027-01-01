// Run after npm run build -w antics-ui with node --test packages/antics/test/graphemes.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { DominoToppleText, PluckedRopeText, FridgeMagnets404, MaintenanceFlapBoard } from '../dist/index.js'

const render = (component, props) => renderToStaticMarkup(createElement(component, props))
const letters = ['न', 'म', 'स्ते', '👩‍🚀', '🇮🇳', 'e\u0301', 'بِ']

for (const component of [DominoToppleText, PluckedRopeText]) {
  test(`${component.name} renders one animated span per grapheme`, () => {
    const html = render(component, { children: letters.join('') })
    assert.deepEqual(Array.from(html.matchAll(/<span data-l=""[^>]*>(.*?)<\/span>/gu), m => m[1]), letters)
  })
}

test('fridge magnets keep the message and loose letters intact', () => {
  const html = render(FridgeMagnets404, { message: 'A 🇮🇳', spares: '👩‍🚀 e\u0301' })
  assert.deepEqual(Array.from(html.matchAll(/aria-label="Magnet (.*?)\. Arrow/gu), m => m[1]), ['A', '🇮🇳', '👩‍🚀', 'E\u0301'])
})

test('the flap board clips and centers by visible letters', () => {
  const clipped = render(MaintenanceFlapBoard, { text: '👩‍🚀AB', cells: 2 })
  assert.match(clipped, /aria-label="👩‍🚀A"/u)
  const open = render(MaintenanceFlapBoard, { text: 'ABC', open: true, openText: '🇮🇳' })
  assert.deepEqual(Array.from(open.matchAll(/<i aria-hidden="true"><b>(.*?)<\/b>/gu), m => m[1]), [' ', '🇮🇳', ' '])
})

test('without Intl.Segmenter the fallback still keeps surrogate pairs intact', () => {
  const original = Intl.Segmenter
  try {
    Intl.Segmenter = undefined
    const html = render(MaintenanceFlapBoard, { text: '🚀A', cells: 1 })
    assert.match(html, /aria-label="🚀"/u)
  } finally {
    Intl.Segmenter = original
  }
})
