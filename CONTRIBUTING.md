# Contributing to antics

Thanks for wanting to add an antic. This page is the whole contract.

## What an antic is

A small, playful React component for a moment that is not the main feature: a
festival, a wait, an error, a win, a hidden surprise. Every antic must:

1. **Play with the real UI.** It wraps or targets an element of the host app
   (a prompt box, a card, a navbar, a button, a progress bar) or reacts to the
   cursor, typing or scrolling. A plain full-screen overlay is not an antic.
2. **Be a toy.** The user can do something with it, not only watch it.
3. **Never get in the way.** The wrapped element keeps every click, focus and
   keystroke. Nothing blocks the task or makes a wait longer.

## The antics budget ("lightweight", defined)

| Rule | Limit |
| --- | --- |
| Size | ≤ 6 kB minified + gzipped per component, including the core it uses |
| Dependencies | 0 besides React |
| Assets and network | 0 image, audio or font files, 0 requests; draw everything in code |
| Idle cost | No frames while nothing moves, the tab is hidden or it is off screen |
| Objects | State a hard cap (`maxObjects`) and stay under it; one canvas at most |
| Reduced motion | A still or motion-free version under `prefers-reduced-motion` |
| Clean exit | Unmounting removes every listener, timer and DOM node it added |

## Files

Each antic lives in `packages/antics/src/components/<slug>/`:

```
index.tsx   the component (named export) and its props type. Nothing else exported.
meta.ts     export const meta: AnticMeta  (see src/types.ts)
demo.tsx    export default function Demo()  — the live preview on the site
```

`<slug>` is kebab-case and is also the import path: `import { SnowPile } from 'antics-ui/snow-pile'`.
The component name is the slug in PascalCase (start with a letter: `404-fridge-magnets` → `FridgeMagnets404`).

Read `components/snow-pile/` first. It is the reference implementation.

## The core (`src/core`)

Import from `'../../core'`.

- `useAnticCanvas(draw, enabled)` → `{ ref, wake }`. Calls `draw(frame)` once per
  animation frame with `{ ctx, canvas, w, h, dt, t, pointer, reduced }`. Sizes
  are CSS pixels; the pointer is in canvas coordinates with smoothed velocity
  and a `down` flag. **Return `false` from `draw` when nothing is moving** and
  the loop sleeps until the next pointer event, resize, or `wake()`. Under
  `frame.reduced`, draw one still frame and return `false`.
  `ctx` understands `var(--accent)` in colours. If you paint on a second canvas
  of your own, pass colours through `frame.readColor` first.
- `<AnticHost canvasRef bleed>` wraps children in a `position: relative` div and
  lays a click-through canvas over them. `bleed` lets the canvas reach outside
  the element (`[top, right, bottom, left]` px). The element's box inside the
  canvas is then at `(left, top)` with size `(w - left - right, h - top - bottom)`.
- `<AnticOverlay canvasRef>` is a click-through canvas pinned over the viewport,
  for page-level antics such as cursor trails.
- `useEnabled({ active, from, to })` → boolean. Every antic accepts
  `AnticProps` (`active`, `from`, `to`) and passes them here.
- `useToday()` → the start of the local day in ms. Renders again at midnight, so
  use it for anything that counts days.
- `HeightMap` for things that pile up on a top edge (`add`, `take`, `at`, `settle`).
- `useReducedMotion()`, `prefersReducedMotion()`, `inWindow()`, `rand`, `pick`,
  `clamp`, `lerp`, `TAU`.

DOM or SVG antics do not need the canvas hook; use plain effects and CSS
(inline styles or a `<style>` element you render yourself).

If the core lacks something, write it inside your component folder. Please do
not edit `src/core` in the same change as a new component.

## Code rules

- TypeScript, strict. No `enum`, no constructor parameter properties, use
  `import type` for types (`erasableSyntaxOnly`, `verbatimModuleSyntax`).
- No per-frame allocations in hot loops where avoidable; pool or cap arrays.
- Canvases are `pointer-events: none`. To react to presses, listen on `window`
  and hit-test. Only call `preventDefault()` when the press really lands on
  your toy.
- If you add real DOM controls (a game area, a button), they must be keyboard
  reachable, and Escape must dismiss anything modal.
- Colours come from props with sensible defaults that read on both dark and
  light pages. Do not depend on the demo site's CSS variables in `index.tsx`.
- Original artwork only: no trademarked characters, logos or sounds.
- Festivals: decorations, food, lights and games are welcome; do not depict
  deities or acts of worship.

## Quality bar

- **Looks right on dark and light.** The showcase site is dark (page `#0b0d12`,
  panels `#141821`, text `#e8ecf3`); defaults must read well there and stay
  usable on light pages through colour props.
- **Interesting at rest.** The preview should show something inviting before
  the visitor touches it (a dusting of snow already there, one diya lit).
- **Craft.** Smooth easing, believable motion, tasteful colours. Mentally
  simulate the first frame, a resize, a second trigger while the first is
  still running, and the reduced-motion path.
- **Scoped.** Effects stay inside the wrapped element (plus its bleed). Never
  touch `document.body`, never hide the cursor, never hijack scrolling.
- **Honest waits and errors.** A waiting antic never lengthens the wait or
  hides the result. An error or empty-state antic never hides or delays the
  recovery action, and never jokes about lost data or money.
- **Celebrations are brief**, triggered by a prop, take an `intensity` where it
  makes sense, make no sound by default, and go back to sleep.
- **Easter eggs** bundle trigger and payoff, also accept a controlled prop so a
  demo button can fire them, dismiss with Escape and restore everything.
- **Not a re-skin.** Do not duplicate the mechanic of an existing component.
  Check `src/components/` first.
- Make it customisable: colours, sizes, counts and text come from props. Give number props a
  `range` in `meta.ts` so the site can show a slider, and set `goes` to say what it is put on.
- Set `meta.since` to the version the component ships in.

## Demo rules

- `demo.tsx` shows the antic on a believable piece of UI. Use the helpers in
  `src/demo-kit.tsx` (`DemoStage`, `DemoPrompt`, `DemoCard`, `DemoButton`,
  `DemoNav`) and the site's CSS variables (`--bg --panel --panel-2 --border
  --fg --muted --accent --accent-fg --radius`).
- The demo must be interesting within two seconds and fit a 720 × 380 box.
- Do not pass `from`/`to` in the demo, so it always runs.
- If the antic needs a trigger (a win, going offline, a key sequence), give the
  demo a button that fires it, and say so in `meta.tryIt`.

## Check your work

```
npm run gen                    # regenerate src/index.ts
npm run typecheck -w antics-ui    # types
npm run dev                    # see it on the site
```

### Checking live reduced motion

When changing the canvas loop, try Snow Pile, Aurora Ribbon Header and Firefly
Cup Gather on the demo site. In Chrome DevTools, open Rendering and emulate
`prefers-reduced-motion`. Keep the pointer still and the canvas in view.

1. Start with `no-preference`. While the animation is moving, switch to
   `reduce`. It should draw a still frame and stop.
2. Without reloading or moving the pointer, switch back to `no-preference`.
   The sleeping animation should resume on its own.
3. Open the demo with `reduce` already set. It should start still and resume
   when you switch to `no-preference`.


Run the full offline suite from the repository root with `npm test`.
