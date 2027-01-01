import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { TAU, clamp, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'

export interface AgentStepMarbleRunProps extends AnticProps {
  /** The names of the steps, in order. */
  steps: readonly string[]
  /** How many steps are finished. When all are, `children` show instead. */
  current: number
  /** The result of the run. */
  children?: ReactNode
  /** Height of one step in px. Default 52. */
  rowHeight?: number
  /** Colours of the marbles, in turn. */
  colors?: readonly string[]
  /** Colour of the rails and the tray. */
  railColor?: string
  /** Radius of a marble in px. Default 9. */
  marbleSize?: number
  /** Most marbles at once, up to 30. Default 18. */
  maxMarbles?: number
  /** Accessible name of the progressbar. */
  label?: string
  className?: string
  style?: CSSProperties
}

interface Marble {
  x: number
  y: number
  vx: number
  vy: number
  hue: number
  turn: number
  held: boolean
}

const COLORS = ['#ff6b81', '#ffc24b', '#4fd1a5', '#5aa9ff', '#b78bff']
const TRAY = 40
const G = 900
const { abs, min, max, hypot, cos, sin } = Math

interface LoaderProps {
  draw: (frame: Frame, out: number) => boolean
  /** A press at canvas x, y. Return 1 if it landed on the toy, 2 if it picked something up. */
  press: (x: number, y: number) => number
  poke: (dir: number) => void
  done: boolean
  /** Seconds the canvas plays on over the finished content. */
  tail: number
  play: boolean
  height: number
  label: string
  value: number
  className?: string
  style?: CSSProperties
  children?: ReactNode
}

/** The box and canvas. The progressbar lies beside the list, so it never hides the steps from a screen reader. */
function Loader({ draw, press, poke, done, tail, play, height, label, value, className, style, children }: LoaderProps) {
  const host = useRef<HTMLDivElement | null>(null)
  const [gone, setGone] = useState(done)
  const live = !done || !gone
  const out = useRef(0)
  const { ref, wake } = useAnticCanvas((f) => {
    out.current = done ? out.current + f.dt : 0
    f.ctx.clearRect(0, 0, f.w, f.h)
    if (done && (f.reduced || out.current > tail)) {
      setGone(true)
      return false
    }
    return draw(f, out.current)
  }, live)
  useEffect(() => {
    if (!done) setGone(false)
  }, [done])

  const latest = useRef(press)
  latest.current = press
  const on = play && !done
  useEffect(() => {
    const el = host.current
    if (!el || !on) return
    let mine = 0
    const down = (e: PointerEvent) => {
      const box = ref.current!.getBoundingClientRect()
      mine = e.button ? 0 : latest.current(e.clientX - box.left, e.clientY - box.top)
      if (mine) wake()
    }
    // only a marble under the finger keeps the page from scrolling
    const touch = (e: TouchEvent) => mine > 1 && e.preventDefault()
    el.addEventListener('pointerdown', down)
    el.addEventListener('touchstart', touch, { passive: false })
    return () => {
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('touchstart', touch)
    }
  }, [on])

  return (
    <div ref={host} data-antic="" className={className} style={{ position: 'relative', touchAction: on ? 'pan-y' : undefined, ...style }}>
      {children}
      {!done && (
        <div
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(value * 100)}
          tabIndex={play ? 0 : undefined}
          onKeyDown={(e: KeyboardEvent) => {
            const dir = { ArrowLeft: -1, ArrowRight: 1, ' ': 0, Enter: 0 }[e.key]
            if (dir === undefined) return
            e.preventDefault()
            poke(dir)
            wake()
          }}
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none', borderRadius: 16 }}
        />
      )}
      {live && (
        <canvas
          ref={ref}
          aria-hidden="true"
          style={{ position: 'absolute', top: `calc(50% - ${(height - 60) / 2}px)`, left: 0, width: '100%', height, pointerEvents: 'none', zIndex: 1 }}
        />
      )}
    </div>
  )
}


/**
 * An agent's step list with rails between the rows. A finished step releases a
 * marble; rails can be tipped, marbles thrown, and more of them dropped in.
 */
export function AgentStepMarbleRun({
  steps,
  current,
  children,
  rowHeight = 52,
  colors = COLORS,
  railColor = '#b9834f',
  marbleSize = 9,
  maxMarbles = 18,
  label = 'Agent progress',
  className,
  style,
  ...schedule
}: AgentStepMarbleRunProps) {
  const enabled = useEnabled(schedule)
  const n = steps.length
  const at = clamp(Math.floor(current) || 0, 0, n)
  const done = at >= n
  const cap = clamp(Math.round(maxMarbles), 1, 30)
  const height = n * rowHeight + TRAY + 8
  const s = useRef({ list: [] as Marble[], tip: [] as number[], dtip: [] as number[], seen: -1, serial: 0, rail: -1, held: null as Marble | null, w: 1, side: 1, calm: 0, drop: null as [number, number] | null }).current

  /** Rail i: its two ends, high side first on even rows. */
  const rail = (i: number, w: number) => {
    const left = i % 2 === 0
    const reach = w * 0.86
    const cx = left ? reach / 2 + 2 : w - reach / 2 - 2
    const cy = (i + 1) * rowHeight - 9
    const a = (left ? 1 : -1) * 0.045 + (s.tip[i] || 0)
    const dx = (cos(a) * reach) / 2
    const dy = (sin(a) * reach) / 2
    return [cx - dx, cy - dy, cx + dx, cy + dy, a, cx]
  }
  const add = (x: number, y: number, vx = 0) => {
    if (s.list.length >= cap) s.list.splice(s.list.findIndex((m) => !m.held), 1)
    s.list.push({ x, y, vx, vy: 0, hue: s.serial++, turn: rand(0, 6), held: false })
    s.calm = 0
  }

  const draw = ({ ctx, w, h, dt, pointer, reduced }: Frame, out: number) => {
    s.w = w
    const r = marbleSize
    const floor = height - 9
    if (s.seen < 0 || s.seen > at || reduced) {
      // steps that were already finished have their marbles in the tray
      s.list.length = 0
      for (let i = 0; i < min(at, cap); i++) add(w * 0.5 + (i - at / 2) * r * 2.1, floor - r)
      s.seen = at
    }
    while (s.seen < at) {
      const i = s.seen++
      const left = i % 2 === 0
      add(left ? 14 : w - 14, (i + 1) * rowHeight - 34, left ? 40 : -40)
    }
    if (s.drop) {
      add(...s.drop)
      s.drop = null
    }
    if (!pointer.down) {
      if (s.held) {
        s.held.held = false
        s.held.vx = clamp(pointer.vx, -900, 900)
        s.held.vy = clamp(pointer.vy, -900, 900)
        s.held = null
      }
      s.rail = -1
    }

    /* rails tip towards the finger and spring back */
    let busy = done || !!s.held || s.rail >= 0
    for (let i = 0; i < n; i++) {
      const [, , , , , cx] = rail(i, w)
      // at the end every rail swings down and lets go of what is on it
      const want = done ? (i % 2 ? -1.1 : 1.1) : s.rail === i ? clamp((pointer.x - cx) / (w * 0.3), -1, 1) * 0.12 : 0
      const cur = s.tip[i] || 0
      s.dtip[i] = (s.dtip[i] || 0) + ((want - cur) * (done ? 120 : 260) - (s.dtip[i] || 0) * 17) * dt
      s.tip[i] = reduced ? want : cur + s.dtip[i] * dt
      if (abs(s.tip[i]) > 0.001) busy = true
    }

    /* marbles */
    let motion = 0
    const steps2 = 6
    const q = reduced ? 0 : dt / steps2
    for (let k = 0; k < steps2 && q; k++) {
      for (const m of s.list) {
        if (m.held) {
          const tx = clamp(pointer.x, r, w - r)
          const ty = clamp(pointer.y, r, floor - r)
          m.vx = clamp((tx - m.x) * 40, -1500, 1500)
          m.vy = clamp((ty - m.y) * 40, -1500, 1500)
        } else m.vy += (done ? 1.6 : 1) * G * q
        const ox = m.x
        m.x += m.vx * q
        m.y += m.vy * q
        for (let i = 0; i < n && !done; i++) {
          const [ax, ay, bx, by] = rail(i, w)
          const len2 = (bx - ax) ** 2 + (by - ay) ** 2
          const u = clamp(((m.x - ax) * (bx - ax) + (m.y - ay) * (by - ay)) / len2, 0, 1)
          const ex = m.x - ax - (bx - ax) * u
          const ey = m.y - ay - (by - ay) * u
          const d = hypot(ex, ey) || 0.01
          const reach = r + 3
          if (d >= reach) continue
          const nx = ex / d
          const ny = ey / d
          m.x += nx * (reach - d)
          m.y += ny * (reach - d)
          const into = m.vx * nx + m.vy * ny
          if (into < 0) {
            const b = into < -60 ? 1.35 : 1
            m.vx -= nx * into * b
            m.vy -= ny * into * b
          }
          // the rail moves under it
          m.vy += s.dtip[i] * (m.x - (ax + bx) / 2) * 0.02
        }
        if (m.x < r || m.x > w - r) {
          m.x = clamp(m.x, r, w - r)
          m.vx *= -0.4
        }
        if (!done && m.y > floor - r) {
          m.y = floor - r
          m.vy = m.vy > 60 ? -m.vy * 0.3 : 0
          m.vx *= 1 - q * 1.6
        }
        m.turn += (m.x - ox) / r
      }
      for (let i = 0; i < s.list.length; i++) {
        for (let j = i + 1; j < s.list.length; j++) {
          const a = s.list[i]
          const b = s.list[j]
          const ex = b.x - a.x
          const ey = b.y - a.y
          const d = hypot(ex, ey) || 0.01
          if (d >= r * 2) continue
          const nx = ex / d
          const ny = ey / d
          const lap = (r * 2 - d) / 2
          a.x -= nx * lap
          a.y -= ny * lap
          b.x += nx * lap
          b.y += ny * lap
          const into = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny
          if (into < 0) {
            a.vx += nx * into * 0.62
            a.vy += ny * into * 0.62
            b.vx -= nx * into * 0.62
            b.vy -= ny * into * 0.62
          }
        }
      }
    }
    for (const m of s.list) motion = max(motion, hypot(m.vx, m.vy))
    s.calm = motion > 9 ? 0 : s.calm + dt
    if (s.calm < 0.5) busy = true

    /* wood */
    const fade = done ? clamp(1 - out * 1.8, 0, 1) : 1
    const beam = (x: number, y: number, a: number, len: number, thick: number) => {
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(a)
      ctx.globalAlpha = fade
      ctx.beginPath()
      ctx.roundRect(-len / 2, -thick / 2, len, thick, thick / 2)
      ctx.fillStyle = railColor
      ctx.fill()
      const g = ctx.createLinearGradient(0, -thick / 2, 0, thick / 2)
      g.addColorStop(0, 'rgba(255,255,255,.45)')
      g.addColorStop(0.35, 'rgba(255,255,255,0)')
      g.addColorStop(1, 'rgba(30,10,0,.5)')
      ctx.fillStyle = g
      ctx.fill()
      ctx.restore()
    }
    for (let i = 0; i < n; i++) {
      const [ax, ay, bx, by, a, cx] = rail(i, w)
      beam(cx, (ay + by) / 2, a, bx - ax, 6)
      ctx.globalAlpha = fade
      ctx.fillStyle = 'rgba(40,16,0,.55)'
      ctx.beginPath()
      ctx.arc(cx, (ay + by) / 2, 2, 0, TAU)
      ctx.fill()
    }
    // the tray: at the end its two halves swing open
    const swing = done ? min(1.4, out * 7) : 0
    beam(cos(swing) * w * 0.25, floor + 3 + sin(swing) * w * 0.1, swing * 0.7, w / 2, 7)
    beam(w - cos(swing) * w * 0.25, floor + 3 + sin(swing) * w * 0.1, -swing * 0.7, w / 2, 7)
    beam(4, floor - 9, Math.PI / 2, 28, 7)
    beam(w - 4, floor - 9, Math.PI / 2, 28, 7)

    for (const m of s.list) {
      ctx.globalAlpha = done ? clamp((h - m.y) / 40, 0, 1) * clamp(2.6 - out * 2.8, 0, 1) : 1
      ctx.fillStyle = colors[m.hue % colors.length] || COLORS[0]
      ctx.beginPath()
      ctx.arc(m.x, m.y, r, 0, TAU)
      ctx.fill()
      // a twist of white inside, so it can be seen to roll
      ctx.strokeStyle = 'rgba(255,255,255,.6)'
      ctx.lineWidth = r * 0.3
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.arc(m.x + cos(m.turn) * r * 0.5, m.y + sin(m.turn) * r * 0.5, r * 0.52, m.turn + 2.1, m.turn + 4)
      ctx.stroke()
      const g = ctx.createRadialGradient(m.x - r * 0.4, m.y - r * 0.45, 0, m.x, m.y, r)
      g.addColorStop(0, 'rgba(255,255,255,.95)')
      g.addColorStop(0.25, 'rgba(255,255,255,.12)')
      g.addColorStop(0.7, 'rgba(0,0,20,.05)')
      g.addColorStop(1, 'rgba(0,0,20,.5)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(m.x, m.y, r, 0, TAU)
      ctx.fill()
    }
    ctx.globalAlpha = 1
    return !reduced && busy
  }

  const press = (x: number, y: number) => {
    const m = s.list.find((o) => hypot(o.x - x, o.y - y) < marbleSize + 9)
    if (m) {
      m.held = true
      s.held = m
      return 2
    }
    for (let i = 0; i < n; i++) {
      const [ax, ay, bx, by] = rail(i, s.w)
      if (x > ax - 4 && x < bx + 4 && abs(y - (ay + ((by - ay) * (x - ax)) / (bx - ax))) < 11) {
        s.rail = i
        return 1
      }
    }
    if (y > height - 14) return 0
    s.drop = [clamp(x, marbleSize, s.w - marbleSize), y]
    return 1
  }
  const poke = (dir: number) => {
    if (dir) for (let i = 0; i < n; i++) s.dtip[i] = (s.dtip[i] || 0) + dir * 2.6
    else s.drop = [s.w * rand(0.05, 0.5), 6]
  }

  return (
    <Loader draw={draw} press={press} poke={poke} done={done} tail={0.95} play={enabled} height={height + 60} label={label} value={at / (n || 1)} className={className} style={style}>
      {done ? (
        children
      ) : (
        <ol style={{ listStyle: 'none', margin: 0, padding: 0, height, boxSizing: 'border-box', userSelect: 'none', WebkitUserSelect: 'none' }}>
          {steps.map((step, i) => (
            <li
              key={i}
              aria-current={i === at ? 'step' : undefined}
              style={{ display: 'flex', alignItems: 'center', gap: 9, height: rowHeight, paddingBottom: 14, boxSizing: 'border-box', flexDirection: i % 2 ? 'row-reverse' : 'row', opacity: i > at ? 0.5 : 1 }}
            >
              <span
                aria-hidden="true"
                style={{
                  flex: 'none',
                  width: 20,
                  height: 20,
                  borderRadius: 10,
                  boxSizing: 'border-box',
                  border: `2px solid ${i < at ? colors[i % colors.length] : 'currentColor'}`,
                  background: i < at ? colors[i % colors.length] : undefined,
                  opacity: i < at ? 1 : 0.6,
                  color: i < at ? '#10131c' : undefined,
                  fontSize: 12,
                  fontWeight: 800,
                  lineHeight: '16px',
                  textAlign: 'center',
                }}
              >
                {i < at ? '✓' : i === at ? '…' : ''}
              </span>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{step}</span>
            </li>
          ))}
        </ol>
      )}
    </Loader>
  )
}
