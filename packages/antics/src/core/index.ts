/**
 * antics core: the small shared layer every component is built on.
 *
 * - useAnticCanvas: one canvas, one requestAnimationFrame loop that sleeps
 *   when the tab is hidden, the canvas is off screen, or the component says
 *   nothing is moving.
 * - useEnabled: `active` flag plus an optional `from`/`to` date window.
 * - HeightMap: cheap "stuff piles up on top of an element" accumulation.
 * - A few math helpers.
 *
 * No dependencies. Keep it that way.
 */
import { useEffect, useRef, useState, type RefObject } from 'react'
import { isPrimaryPress } from './press'

export const TAU = Math.PI * 2
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
/** Random number in [lo, hi). */
export const rand = (lo = 0, hi = 1) => lo + Math.random() * (hi - lo)
export const pick = <T,>(list: readonly T[]): T => list[(Math.random() * list.length) | 0]

/* ------------------------------------------------------------------ */
/* Reduced motion                                                      */
/* ------------------------------------------------------------------ */

const RM = '(prefers-reduced-motion: reduce)'

export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia(RM).matches
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    const mq = matchMedia(RM)
    const sync = () => setReduced(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])
  return reduced
}

/* ------------------------------------------------------------------ */
/* Scheduling                                                          */
/* ------------------------------------------------------------------ */

/** Props every antic accepts. */
export interface AnticProps {
  /** Turn the antic off without unmounting it. Default `true`. */
  active?: boolean
  /** Start of the yearly window, `"MM-DD"`. Needs `to`. */
  from?: string
  /** End of the yearly window, `"MM-DD"`, inclusive. May wrap past new year. */
  to?: string
}

function parseMD(s: string): number {
  const m = /^(\d{1,2})-(\d{1,2})$/.exec(s.trim())
  const mo = m ? +m[1] : 0
  const d = m ? +m[2] : 0
  if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return mo * 100 + d
  console.warn(`[antics] Invalid date "${s}" (expected "MM-DD")`)
  return NaN
}

/** Is `now` inside the yearly `"MM-DD"` window? No window means always. */
export function inWindow(from?: string, to?: string, now: Date = new Date()): boolean {
  if (!from || !to) return true
  const n = (now.getMonth() + 1) * 100 + now.getDate()
  const f = parseMD(from)
  const t = parseMD(to)
  if (Number.isNaN(f) || Number.isNaN(t)) return false
  return f <= t ? n >= f && n <= t : n >= f || n <= t
}

/**
 * Calls `sync` now, at every local midnight and when the tab is shown again.
 * Returns a function that stops it.
 */
export function onNewDay(sync: () => void): () => void {
  let timer = 0
  const run = () => {
    sync()
    clearTimeout(timer)
    // Local midnight can be more or less than 24 hours away.
    const now = new Date()
    const time = now.getTime()
    timer = window.setTimeout(run, now.setHours(24, 0, 0, 0) - time)
  }
  const onVisibility = () => {
    if (!document.hidden) run()
  }
  run()
  document.addEventListener('visibilitychange', onVisibility)
  return () => {
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', onVisibility)
  }
}

/** The start of the local day in ms. Renders again when a new day begins. */
export function useToday(): number {
  const [today, setToday] = useState(() => new Date().setHours(0, 0, 0, 0))
  useEffect(() => onNewDay(() => setToday(new Date().setHours(0, 0, 0, 0))), [])
  return today
}

/** Resolves `active` + `from`/`to` after mount (so server and client agree). */
export function useEnabled({ active = true, from, to }: AnticProps): boolean {
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (!active || !from || !to) {
      setOn(active)
      return
    }
    return onNewDay(() => setOn(inWindow(from, to)))
  }, [active, from, to])
  return on
}

/* ------------------------------------------------------------------ */
/* Canvas loop                                                         */
/* ------------------------------------------------------------------ */

export interface Pointer {
  /** Position in canvas CSS pixels. Far off screen until the pointer moves. */
  x: number
  y: number
  /** Smoothed velocity in px/s. */
  vx: number
  vy: number
  down: boolean
  /** Pointer is over the canvas box. False once the mouse leaves the window or a finger lifts. */
  inside: boolean
}

export interface Frame {
  ctx: CanvasRenderingContext2D
  canvas: HTMLCanvasElement
  /** Canvas size in CSS pixels. */
  w: number
  h: number
  /** Seconds since the previous frame, capped at 0.05. */
  dt: number
  /** Seconds this loop has been running. */
  t: number
  pointer: Pointer
  /** The user asked for reduced motion: draw a still frame and return false. */
  reduced: boolean
  /** Turns `var(--x)` into a finished colour. Only needed for a second canvas: `ctx` does it by itself. */
  readColor: (color: string) => string
}

/** Return `false` to put the loop to sleep until the next pointer event, resize or `wake()`. */
export type Draw = (frame: Frame) => boolean | void

export interface AnticCanvas {
  ref: RefObject<HTMLCanvasElement | null>
  /** Restart a sleeping loop. Safe to call any time. */
  wake: () => void
}

/**
 * A canvas cannot read `var(--accent)`: it throws, or paints black. This lets a hidden element inside
 * the canvas work the colour out, for everything painted with `ctx`. Returns that reader, and a way to
 * make it look again.
 */
function readVars(ctx: CanvasRenderingContext2D) {
  const probe = document.createElement('i')
  probe.style.display = 'none'
  let known: Record<string, string> = {}
  const readColor = (value: string) => {
    if (!/var\(/.test(value)) return value
    if (!known[value]) {
      ctx.canvas.append(probe)
      probe.style.color = value
      known[value] = getComputedStyle(probe).color
    }
    return known[value]
  }
  const proto = CanvasRenderingContext2D.prototype
  for (const key of ['fillStyle', 'strokeStyle', 'shadowColor']) {
    const own = Object.getOwnPropertyDescriptor(proto, key)!
    Object.defineProperty(ctx, key, { ...own, set: (value) => own.set!.call(ctx, readColor(value)) })
  }
  for (const key of ['createLinearGradient', 'createRadialGradient', 'createConicGradient'] as const) {
    ctx[key] = (...at: number[]) => {
      const gradient = (proto[key] as (...at: number[]) => CanvasGradient).apply(ctx, at)
      const add = gradient.addColorStop
      gradient.addColorStop = (stop, color) => add.call(gradient, stop, readColor(color))
      return gradient
    }
  }
  const forget = () => {
    known = {}
  }
  return [readColor, forget] as const
}

/**
 * Drives a canvas with a self-pausing animation loop.
 * The canvas is sized to its CSS box (device pixel ratio capped at 2).
 */
export function useAnticCanvas(draw: Draw, enabled = true): AnticCanvas {
  const ref = useRef<HTMLCanvasElement | null>(null)
  const drawRef = useRef(draw)
  drawRef.current = draw
  const wakeRef = useRef<() => void>(() => {})

  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx || !enabled) return

    const pointer: Pointer = { x: -1e4, y: -1e4, vx: 0, vy: 0, down: false, inside: false }
    const [readColor, forget] = readVars(ctx)
    const motion = typeof matchMedia === 'function' ? matchMedia(RM) : null
    const frame: Frame = { ctx, canvas, w: 0, h: 0, dt: 0, t: 0, pointer, reduced: motion?.matches ?? false, readColor }
    let raf = 0
    let last = 0
    let onScreen = true
    let moved = 0
    // a tap can start and end between two frames: hold `down` until draw has seen it
    let unseen = false
    let lifted = false
    let ratio = 0
    let seen = 0
    // frames left to look out for a scale animation around the canvas
    let watch = 0
    // frames the first draw may still wait for that animation, so nothing is placed by a half-grown size
    let hold = 0

    const tick = (now: number) => {
      raf = 0
      frame.dt = clamp((now - last) / 1000, 0, 0.05)
      last = now
      // moving to a sharper screen fires no resize
      if (ratio !== window.devicePixelRatio) resize()
      if (watch > 0) settle()
      if (!frame.w) hold = 60 // scaled down to nothing: there is no room to draw yet
      if (hold && --hold) return watch > 0 ? wake() : undefined
      frame.t += frame.dt
      forget() // the theme may have changed since the last frame
      const keep = drawRef.current(frame)
      unseen = false
      if (lifted) {
        lifted = pointer.down = false
        wake()
      }
      pointer.vx *= 0.86
      pointer.vy *= 0.86
      if (keep !== false || watch > 0) wake()
    }
    const wake = () => {
      if (raf || !onScreen || document.hidden) return
      last = performance.now()
      raf = requestAnimationFrame(tick)
    }
    wakeRef.current = wake

    /** Is the canvas shown at its natural size, with no scale on it or around it? */
    const fits = (r: DOMRect) => Math.abs(r.width - canvas.offsetWidth) < 1 && Math.abs(r.height - canvas.offsetHeight) < 1

    // A dialog that scales in changes our size on screen without firing a resize. Once it has come
    // to rest at its natural size, measure again. Other scales (a hover, a tilt) are left alone.
    const settle = () => {
      const r = canvas.getBoundingClientRect()
      watch--
      if (r.width !== seen) {
        seen = r.width
        watch = 30
        return
      }
      if (watch < 27 && r.width) {
        hold = 0 // it stands still
        if (!frame.w) return resize()
      }
      if (fits(r) && (Math.abs(r.width - frame.w) > 0.5 || Math.abs(r.height - frame.h) > 0.5)) resize()
    }
    // the end of an animation around us, or coming back into view: look again
    const look = (e?: Event) => {
      if (e && !(e.target as Node).contains?.(canvas)) return
      watch = Math.max(watch, 2)
      wake()
    }

    const onMotionChange = (event: MediaQueryListEvent) => {
      frame.reduced = event.matches
      wake()
    }

    const resize = () => {
      const r = canvas.getBoundingClientRect()
      ratio = window.devicePixelRatio
      const dpr = Math.min(ratio || 1, 2)
      frame.w = seen = r.width
      frame.h = r.height
      if (fits(r)) hold = 0
      else watch = 30
      canvas.width = Math.round(r.width * dpr)
      canvas.height = Math.round(r.height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      wake()
    }
    // follow the finger that pressed here and no other, or drawings would jump between them
    let finger = 0
    const onPointer = (e: PointerEvent) => {
      if (e.type === 'pointerdown' ? !isPrimaryPress(e) || (pointer.down && pointer.inside && !e.isPrimary) : e.pointerType === 'touch' && e.pointerId !== finger) return
      if (e.type === 'pointerout') {
        // the mouse left the window, or a finger was lifted
        if (!e.relatedTarget) pointer.inside = false
        return wake()
      }
      const r = canvas.getBoundingClientRect()
      const x = e.clientX - r.left
      const y = e.clientY - r.top
      const now = performance.now()
      const ms = Math.max(now - moved, 8)
      if (e.type === 'pointermove' && pointer.x > -1e3) {
        pointer.vx = lerp(pointer.vx, ((x - pointer.x) / ms) * 1000, 0.5)
        pointer.vy = lerp(pointer.vy, ((y - pointer.y) / ms) * 1000, 0.5)
      }
      moved = now
      pointer.x = x
      pointer.y = y
      pointer.inside = x >= 0 && y >= 0 && x <= r.width && y <= r.height
      if (e.type === 'pointerdown') {
        finger = e.pointerId
        pointer.down = unseen = true
        lifted = false
      } else if (e.type !== 'pointermove') {
        if (unseen) lifted = true
        else pointer.down = false
      }
      wake()
    }

    const ro = new ResizeObserver(resize)
    ro.observe(canvas)
    const io = new IntersectionObserver((entries) => {
      onScreen = entries[entries.length - 1].isIntersecting // the latest state wins
      look()
    })
    io.observe(canvas)
    const events = ['pointermove', 'pointerdown', 'pointerup', 'pointercancel', 'pointerout'] as const
    for (const type of events) window.addEventListener(type, onPointer, { passive: true })
    const ends = ['transitionend', 'animationend'] as const
    for (const type of ends) window.addEventListener(type, look)
    motion?.addEventListener('change', onMotionChange)
    document.addEventListener('visibilitychange', wake)
    // a theme switch is a new class or attribute at the top of the page, or the system going dark: show it even if asleep
    const theme = new MutationObserver(wake)
    for (const el of [document.documentElement, document.body]) theme.observe(el, { attributes: true })
    const dark = motion && matchMedia('(prefers-color-scheme: dark)')
    dark?.addEventListener('change', wake)
    resize()
    if (watch) hold = 60

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      theme.disconnect()
      dark?.removeEventListener('change', wake)
      io.disconnect()
      for (const type of events) window.removeEventListener(type, onPointer)
      for (const type of ends) window.removeEventListener(type, look)
      motion?.removeEventListener('change', onMotionChange)
      document.removeEventListener('visibilitychange', wake)
      wakeRef.current = () => {}
      ctx.clearRect(0, 0, frame.w, frame.h)
    }
  }, [enabled])

  // new props may look different: draw them even if the loop is asleep
  const wake = () => wakeRef.current()
  useEffect(wake)

  return { ref, wake }
}

/* ------------------------------------------------------------------ */
/* Height map                                                          */
/* ------------------------------------------------------------------ */

/**
 * A row of columns along the top edge of an element. Things land on it,
 * pile up, slump sideways and can be scooped away. Far cheaper than physics.
 */
export class HeightMap {
  h: Float32Array
  step: number

  constructor(width: number, step = 4) {
    this.step = step
    this.h = new Float32Array(Math.max(2, Math.ceil(width / step) + 1))
  }

  private i(x: number) {
    return clamp(Math.round(x / this.step), 0, this.h.length - 1)
  }

  /** Height at x (px from the left edge). */
  at(x: number): number {
    return this.h[this.i(x)]
  }

  /** Drop `amount` at x, spread over neighbours, never above `max`. */
  add(x: number, amount: number, max: number) {
    const c = this.i(x)
    for (let d = -2; d <= 2; d++) {
      const j = c + d
      if (j < 0 || j >= this.h.length) continue
      this.h[j] = Math.min(max, this.h[j] + amount * (1 - Math.abs(d) / 3))
    }
  }

  /** Scoop everything within `radius` of x. Returns how much was removed. */
  take(x: number, radius: number, strength = 1): number {
    let taken = 0
    const from = this.i(x - radius)
    const to = this.i(x + radius)
    for (let j = from; j <= to; j++) {
      const fall = 1 - Math.abs(j * this.step - x) / (radius + this.step)
      const cut = this.h[j] * clamp(fall * strength, 0, 1)
      this.h[j] -= cut
      taken += cut
    }
    return taken
  }

  /** Let steep piles slump. Call once per frame. */
  settle(dt: number, rate = 6) {
    const h = this.h
    const k = Math.min(1, rate * dt)
    for (let j = 1; j < h.length - 1; j++) {
      h[j] += ((h[j - 1] + h[j + 1]) / 2 - h[j]) * k * 0.5
    }
  }
}

/**
 * A ref that makes an element unreachable by pointer, keyboard and screen reader while `on`.
 * React 18 drops the `inert` attribute, so it is set on the element itself. `also` is filled as usual.
 */
export const inert =
  (on: boolean, also?: { current: unknown }) =>
  (el: HTMLElement | null): void => {
    if (also) also.current = el
    if (el) el.inert = on
  }

export { AnticHost, AnticOverlay, type HostProps } from './host'
