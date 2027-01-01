import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, TAU, clamp, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'
import { hiddenText } from '../../core/canvas-text'

export interface TestDotMatrixProps extends AnticProps {
  /** Number of tests in the run: one dot each (the grid draws at most 600). */
  total: number
  /** The real result of each test by index. Anything but "pass" or "fail" is still pending. */
  results: readonly (string | null | undefined)[]
  /** Test names by index, shown when a dot is hovered. */
  names?: readonly string[]
  /** The suite has finished: render `children` instead, in the same render. */
  done?: boolean
  /** The summary line or report, shown once `done` is true. */
  children?: ReactNode
  /** Dots per row. Default 16. */
  columns?: number
  /** Dot diameter in px. Default 9. */
  size?: number
  /** Space between dots in px. Default 6. */
  gap?: number
  /** Colour of a passed test. */
  pass?: string
  /** Colour of a failed test. */
  fail?: string
  /** Colour of a test that has not reported yet. */
  pending?: string
  /** Colour pending dots flash as a ripple passes. */
  glow?: string
  /** Accessible name. Default "Running tests". */
  label?: string
  className?: string
  style?: CSSProperties
}

const MAX_DOTS = 600
const MAX_RIPPLES = 8
const BLEED = 26 // room for the tooltip and for dots pushed outward
const SPEED = 210 // ripple front, px/s
const BAND = 26 // half width of the ripple front, px

/**
 * A test run as a grid with one dot per test. Dots turn pass or fail as the
 * real results report, a failure sends out a ripple, and sweeping the pointer
 * sends more. Hover a dot to read its name.
 */
export function TestDotMatrix({
  total,
  results,
  names,
  done = false,
  children,
  columns = 16,
  size = 9,
  gap = 6,
  pass = '#4cc38a',
  fail = '#ff6b6b',
  pending = 'rgba(128,140,165,.32)',
  glow = '#6ea8fe',
  label = 'Running tests',
  className,
  style,
  ...schedule
}: TestDotMatrixProps) {
  const enabled = useEnabled(schedule)
  const s = useRef({
    /** Result code each dot was last drawn with: 0 pending, 1 pass, 2 fail. */
    seen: new Uint8Array(MAX_DOTS),
    /** Seconds left of each dot's arrival pop. */
    pop: new Float32Array(MAX_DOTS),
    /** x, y, age, strength per ripple. */
    ripples: [] as number[][],
    fresh: true,
    lx: 0,
    ly: 0,
  }).current

  const n = clamp(Math.floor(total) || 0, 0, MAX_DOTS)
  const cols = clamp(Math.floor(columns) || 1, 1, Math.max(1, n))
  const rows = Math.ceil(n / cols) || 1
  const cell = size + gap
  const fullW = cols * cell - gap
  const fullH = rows * cell - gap

  let reported = 0
  const failures: string[] = []
  for (let i = 0; i < total; i++) {
    const r = results[i]
    if (r === 'pass' || r === 'fail') reported++
    if (r === 'fail') failures.push(names?.[i]?.trim() || `Test ${i + 1}`)
  }

  const ripple = (x: number, y: number, strength: number) => {
    if (s.ripples.length >= MAX_RIPPLES) s.ripples.shift()
    s.ripples.push([x, y, 0, strength])
  }

  const draw = ({ ctx, w, h, dt, pointer, reduced }: Frame) => {
    const k = (w - BLEED * 2) / fullW // the grid shrinks to fit a narrow container
    const step = cell * k
    const rad = (size * k) / 2
    const ripples = s.ripples
    let moving = false
    ctx.clearRect(0, 0, w, h)

    if (!reduced) {
      // the pointer leaves a ripple every so often as it sweeps across
      const far = Math.hypot(pointer.x - s.lx, pointer.y - s.ly)
      if (pointer.inside && far > 24) {
        ripple((s.lx = pointer.x), (s.ly = pointer.y), clamp(Math.hypot(pointer.vx, pointer.vy) / 500, 0.4, 1))
      }
      if (s.fresh && n) ripple(BLEED, BLEED, 0.8) // one ripple on arrival shows the grid is live
      for (let j = ripples.length - 1; j >= 0; j--) {
        if ((ripples[j][2] += dt) > 1.5) ripples.splice(j, 1)
      }
      moving = ripples.length > 0
    }

    const hc = Math.floor((pointer.x - BLEED + (gap * k) / 2) / step)
    const hr = Math.floor((pointer.y - BLEED + (gap * k) / 2) / step)
    const hover = hc >= 0 && hc < cols && hr >= 0 && hr * cols + hc < n ? hr * cols + hc : -1

    for (let i = 0; i < n; i++) {
      const r = results[i]
      const code = r === 'pass' ? 1 : r === 'fail' ? 2 : 0
      let x = BLEED + (i % cols) * step + rad
      let y = BLEED + Math.floor(i / cols) * step + rad
      if (code !== s.seen[i]) {
        s.seen[i] = code
        if (!s.fresh && !reduced && code) {
          s.pop[i] = 0.3
          if (code > 1) ripple(x, y, 0.7)
        }
      }
      let bump = 0
      for (const rp of ripples) {
        const dx = x - rp[0]
        const dy = y - rp[1]
        const d = Math.hypot(dx, dy) || 1
        const u = (d - rp[2] * SPEED) / BAND
        if (u > -1 && u < 1) {
          const lift = rp[3] * Math.exp(-rp[2] * 1.8) * Math.cos((u * Math.PI) / 2) ** 2
          bump += lift
          x += (dx / d) * lift * 3
          y += (dy / d) * lift * 3
        }
      }
      let grow = bump * 0.45
      if (s.pop[i] > 0) {
        grow += (s.pop[i] / 0.3) * 0.9
        s.pop[i] -= dt
        moving = true
      }
      ctx.beginPath()
      ctx.arc(x, y, rad * (1 + Math.min(grow, 1.2)) + (i === hover ? 1.5 : 0), 0, TAU)
      ctx.fillStyle = code > 1 ? fail : code ? pass : pending
      ctx.fill()
      if (!code && bump > 0.03) {
        ctx.globalAlpha = Math.min(1, bump)
        ctx.fillStyle = glow
        ctx.fill()
        ctx.globalAlpha = 1
      }
    }
    s.fresh = false

    if (hover >= 0) {
      const code = s.seen[hover]
      const text = `${names?.[hover] ?? `Test ${hover + 1}`} · ${code > 1 ? 'failed' : code ? 'passed' : 'pending'}`
      ctx.font = '600 11px system-ui,sans-serif'
      const half = ctx.measureText(text).width / 2 + 7
      const x = clamp(BLEED + hc * step + rad, half, Math.max(half, w - half))
      const y = BLEED + hr * step - 9
      ctx.fillStyle = 'rgba(15,18,25,.94)'
      ctx.fillRect(x - half, y - 12, half * 2, 19)
      ctx.fillStyle = code > 1 ? fail : code ? pass : '#fff'
      ctx.textAlign = 'center'
      ctx.fillText(text, x, y + 2)
    }
    return moving
  }

  const { ref, wake } = useAnticCanvas(draw, enabled && !done)

  // New results or a new layout: draw them.
  useEffect(wake)
  // Every new run starts without pops for what is already known.
  useEffect(() => {
    s.fresh = true
    s.ripples.length = 0
    s.pop.fill(0)
  }, [done])

  if (done) return <>{children}</>

  return (
    <>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={reported}
        aria-valuetext={`${reported} of ${total} tests, ${failures.length} failed`}
        className={className}
        style={style}
        data-antic=""
      >
        {enabled ? (
          <AnticHost canvasRef={ref} bleed={BLEED} style={{ width: fullW, maxWidth: '100%', aspectRatio: `${fullW} / ${fullH}` }} />
        ) : (
          `${reported} / ${total}`
        )}
      </div>
      {/* Some readers only speak the percentage. Keep names outside the progressbar. */}
      {enabled && failures.length > 0 && <span style={hiddenText}>Failed tests. {failures.join(', ')}</span>}
    </>
  )
}
