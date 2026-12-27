import { useEffect, useMemo, useRef, type CSSProperties } from 'react'
import { clamp, useEnabled, useReducedMotion, type AnticProps } from '../../core'

export interface PluckedRopeTextProps extends AnticProps {
  /** The line of text. Kept on one line; put the component inside your own heading. */
  children: string
  /** Tint of letters while they are pulled off the line. Pass `"currentColor"` for none. */
  accent?: string
  /** Rope tightness: higher makes waves travel faster. Default 1. */
  tension?: number
  /** How quickly waves die out: higher is calmer. Default 1. */
  damping?: number
  className?: string
  style?: CSSProperties
}

const MAX_LETTERS = 120

const LETTER: CSSProperties = { display: 'inline-block', whiteSpace: 'pre' }
// The real text, for screen readers and find-in-page. Not selectable, so a copy
// of the visible letters never comes out doubled.
const SR_ONLY: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  overflow: 'hidden',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap',
  userSelect: 'none',
}

/**
 * A line of text strung on an invisible rope. Brush the cursor through it, or
 * press a letter and let go, and a wave travels along the line, tilting each
 * letter with the slope, and reflects off both ends until it dies away.
 */
export function PluckedRopeText({
  children,
  accent = '#ff9f5a',
  tension = 1,
  damping = 1,
  className,
  style,
  ...schedule
}: PluckedRopeTextProps) {
  const enabled = useEnabled(schedule)
  const reduced = useReducedMotion()
  const root = useRef<HTMLSpanElement | null>(null)
  const chars = useMemo(() => Array.from(children), [children])

  useEffect(() => {
    const el = root.current
    if (!el || !enabled || reduced) return
    const letters = Array.from(el.querySelectorAll<HTMLElement>('[data-l]')).slice(0, MAX_LETTERS)
    const n = letters.length
    if (!n) return
    const y = new Float32Array(n) // px below the line
    const v = new Float32Array(n)
    const cx = new Float32Array(n) // letter centres, px from the left of the line
    let em = 16
    let raf = 0
    let last = 0
    let held = -1
    let pressY = 0
    let pull = 0
    let lastX = NaN // where the pointer was, anywhere on the page
    let lastY = 0
    let pressX = 0
    let lifting = false // the press is being dragged up or down rather than along the text

    const measure = () => {
      em = parseFloat(getComputedStyle(el).fontSize) || 16
      for (let i = 0; i < n; i++) cx[i] = letters[i].offsetLeft + letters[i].offsetWidth / 2
    }
    /** Index of the letter nearest to a viewport x. */
    const at = (clientX: number) => {
      const x = clientX - el.getBoundingClientRect().left
      let best = 0
      for (let i = 1; i < n; i++) if (Math.abs(cx[i] - x) < Math.abs(cx[best] - x)) best = i
      return best
    }
    /** Push a letter and, more softly, its neighbours, so the wave starts smooth. */
    const pluck = (i: number, speed: number) => {
      const max = em * 18
      for (let d = -2; d <= 2; d++) {
        const j = i + d
        if (j >= 0 && j < n) v[j] = clamp(v[j] + speed * (1 - Math.abs(d) * 0.36), -max, max)
      }
      wake()
    }

    const tick = (now: number) => {
      raf = 0
      const dt = clamp((now - last) / 1000, 0, 1 / 30) / 3
      last = now
      const c2 = 900 * clamp(tension, 0.1, 4)
      const drag = 3.5 * damping
      const limit = em * 1.4
      let offset = 0 // furthest letter from the line, px
      let speed = 0 // fastest letter, px/s
      for (let step = 0; step < 3; step++) {
        for (let i = 0; i < n; i++) {
          // both ends are tied down (a still neighbour past each end), so waves reflect
          const yl = i ? y[i - 1] : 0
          const yr = i < n - 1 ? y[i + 1] : 0
          const vl = i ? v[i - 1] : 0
          const vr = i < n - 1 ? v[i + 1] : 0
          let a = c2 * (yl + yr - 2 * y[i]) - 60 * y[i] - drag * v[i] + 20 * (vl + vr - 2 * v[i])
          if (i === held) a += 1200 * (pull - y[i]) - 40 * v[i]
          v[i] += a * dt
        }
        for (let i = 0; i < n; i++) y[i] = clamp(y[i] + v[i] * dt, -limit, limit)
      }
      for (let i = 0; i < n; i++) {
        offset = Math.max(offset, Math.abs(y[i]))
        speed = Math.max(speed, Math.abs(v[i]))
      }

      if (held < 0 && offset < 0.3 && speed < 3) {
        // flat again: drop the inline styles and sleep
        y.fill(0)
        v.fill(0)
        for (let i = 0; i < n; i++) letters[i].style.transform = letters[i].style.color = ''
        return
      }
      for (let i = 0; i < n; i++) {
        const inner = i > 0 && i < n - 1
        const run = (cx[Math.min(i + 1, n - 1)] - cx[Math.max(i - 1, 0)]) * (inner ? 1 : 2) || em
        const tilt = clamp(Math.atan(((i < n - 1 ? y[i + 1] : 0) - (i ? y[i - 1] : 0)) / run), -0.5, 0.5)
        const css = letters[i].style
        css.transform = `translateY(${y[i].toFixed(2)}px) rotate(${tilt.toFixed(3)}rad)`
        const tint = Math.min(100, (Math.abs(y[i]) / em) * 180) | 0
        css.color = tint > 2 ? `color-mix(in srgb, ${accent} ${tint}%, currentColor)` : ''
      }
      // a letter held perfectly still needs no frames until it moves or is let go
      if (held < 0 || speed > 3) raf = requestAnimationFrame(tick)
    }
    const wake = () => {
      if (raf) return
      last = performance.now()
      raf = requestAnimationFrame(tick)
    }

    const onMove = (e: PointerEvent) => {
      const x0 = lastX
      const y0 = lastY
      const dx = (lastX = e.clientX) - x0
      const dy = (lastY = e.clientY) - y0
      if (held >= 0 || !(dx || dy)) return
      // the part of the pointer's path that crossed the line of text: a fast swipe can jump right over it
      const r = el.getBoundingClientRect()
      let from = 0
      let to = 1
      const clip = (p: number, d: number, lo: number, hi: number) => {
        if (d) {
          from = Math.max(from, Math.min((lo - p) / d, (hi - p) / d))
          to = Math.min(to, Math.max((lo - p) / d, (hi - p) / d))
        } else if (p < lo || p > hi) to = -1
      }
      clip(x0, dx, r.left, r.right)
      clip(y0, dy, r.top, r.bottom)
      if (from > to) return
      // crossing the line plucks it by how far the pointer travelled; sliding along it presses each new letter lightly
      if (dy) pluck(at(x0 + (dx * (from + to)) / 2), dy * em * 0.3)
      // In RTL layouts the letter indices can decrease as the pointer moves right.
      const start = at(x0 + dx * from)
      const end = at(x0 + dx * to)
      const d = end > start ? 1 : -1
      for (let i = start; i !== end; i += d) pluck(i + d, em)
    }
    // a new touch starts a new path
    const onPress = (e: PointerEvent) => {
      lastX = e.clientX
      lastY = e.clientY
    }
    // pulling a letter up or down is a pluck, not a text selection; dragging along the line still selects
    const unselect = () => {
      if (lifting) getSelection()?.removeAllRanges()
    }
    const onDown = (e: PointerEvent) => {
      if (e.button) return
      held = at(e.clientX)
      pressX = e.clientX
      pressY = e.clientY
      lifting = false
      pull = em * 0.35
      wake()
    }
    const onDrag = (e: PointerEvent) => {
      if (held < 0) return
      lifting = Math.abs(e.clientY - pressY) > Math.abs(e.clientX - pressX) + 3
      unselect()
      pull = clamp(e.clientY - pressY + em * 0.35, -em * 1.2, em * 1.2)
      wake()
    }
    const onUp = () => {
      if (held < 0) return
      held = -1
      unselect()
      lifting = false
      wake()
    }

    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    el.addEventListener('pointerdown', onDown)
    document.addEventListener('selectionchange', unselect)
    window.addEventListener('pointerdown', onPress, { passive: true })
    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('pointermove', onDrag, { passive: true })
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      el.removeEventListener('pointerdown', onDown)
      document.removeEventListener('selectionchange', unselect)
      window.removeEventListener('pointerdown', onPress)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointermove', onDrag)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      for (let i = 0; i < n; i++) letters[i].style.transform = letters[i].style.color = ''
    }
  }, [enabled, reduced, children, accent, tension, damping])

  return (
    <span
      ref={root}
      className={className}
      style={{ position: 'relative', display: 'inline-block', whiteSpace: 'nowrap', ...style }}
      data-antic=""
    >
      <span style={SR_ONLY}>{children}</span>
      <span aria-hidden="true">
        {chars.map((c, i) => (
          <span key={i} data-l="" style={LETTER}>
            {c}
          </span>
        ))}
      </span>
    </span>
  )
}
