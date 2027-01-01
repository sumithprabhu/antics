import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { AnticHost, TAU, clamp, rand, useAnticCanvas, useEnabled, useToday, type AnticProps, type Frame } from '../../core'
import { isCovered } from '../../core/press'

export interface PaperChainCountdownProps extends AnticProps {
  /** The bar the chain is draped across. */
  children: ReactNode
  /** Loops left. Leave it out to count the days until `date`. */
  days?: number
  /** The day being counted down to, `"MM-DD"`. Default "12-25". */
  date?: string
  /** Paper colours, used in turn. */
  colors?: string[]
  /** Size of one loop in px. Default 34. */
  linkSize?: number
  /** Word after the number on the tag. Default "days". */
  unit?: string
  /** What the tag says when the last loop is gone. Default "Today!". */
  doneText?: string
  /** Change it to hang the full chain up again. */
  resetKey?: string | number
  /** Called with the loops left after one is torn off. */
  onTear?: (left: number) => void
  className?: string
  style?: CSSProperties
}

interface Node {
  x: number
  y: number
  ox: number
  oy: number
}
/** A torn-off loop, or a snip of confetti, on its way down. */
interface Scrap {
  x: number
  y: number
  vx: number
  vy: number
  a: number
  va: number
  color: string
  /** 1 for a whole strip, less for a snip. */
  size: number
  held: boolean
}

const { hypot, min, max, sin, cos, abs, round, atan2, exp } = Math
const DROP = 210 // room under the bar
const MAX_LINKS = 31
const MAX_SCRAPS = 110
const PULL = 46 // how far a loop can be pulled before it tears
const COLORS = ['#e23b4a', '#2f9e6e', '#f4b740', '#f1ece0', '#3a7bd5']

const daysUntil = (date: string, today: Date) => {
  const [m, d] = date.split('-').map(Number)
  const next = new Date(today.getFullYear(), m - 1, d)
  if (next < today) next.setFullYear(next.getFullYear() + 1)
  return round((+next - +today) / 864e5)
}

/**
 * A paper chain hangs across the bar, one loop for each day left. Pull a loop
 * and it tears off in your hand and flutters down, and the shorter chain
 * swings back together. Tear the last one and the snippets fly.
 */
export function PaperChainCountdown({
  children,
  days,
  date = '12-25',
  colors = COLORS,
  linkSize = 34,
  unit = 'days',
  doneText = 'Today!',
  resetKey,
  onTear,
  className,
  style,
  ...schedule
}: PaperChainCountdownProps) {
  const enabled = useEnabled(schedule)
  const today = useToday()
  const requested = max(0, round(days ?? daysUntil(date, new Date(today))))
  const full = clamp(requested, 0, MAX_LINKS)
  const [left, setLeft] = useState(0)
  const [shownLeft, setShownLeft] = useState(requested)
  const s = useRef({
    /** Joints between loops: one more than there are loops. */
    nodes: [] as Node[],
    /** Colour number of each loop. */
    links: [] as number[],
    scraps: [] as Scrap[],
    want: -1,
    /** Loops in the whole chain, with none torn off. */
    full: 0,
    w: 0,
    grab: -1,
    /** Where it was grabbed. */
    gx: 0,
    gy: 0,
    down: false,
    /** Length of the string at each end. */
    string: 0,
    cut: false,
  }).current

  const near = (x: number, y: number) => {
    let best = -1
    let d = linkSize * 0.62
    for (let i = 0; i < s.links.length; i++) {
      const a = s.nodes[i]
      const b = s.nodes[i + 1]
      const e = hypot((a.x + b.x) / 2 - x, (a.y + b.y) / 2 - y)
      if (e < d) {
        d = e
        best = i
      }
    }
    return best
  }

  const scrap = (x: number, y: number, color: string, size: number, vx: number, vy: number, held = false) => {
    if (s.scraps.length < MAX_SCRAPS) s.scraps.push({ x, y, vx, vy, a: rand(0, TAU), va: rand(-5, 5), color, size, held })
  }

  const tear = (i: number, inHand: boolean) => {
    const a = s.nodes[i]
    const b = s.nodes[i + 1]
    const x = (a.x + b.x) / 2
    const y = (a.y + b.y) / 2
    const color = colors[s.links[i] % colors.length] ?? COLORS[0]
    scrap(x, y, color, 1, 0, 0, inHand)
    for (let k = 0; k < 7; k++) scrap(x, y, color, rand(0.12, 0.22), rand(-150, 150), rand(-190, 20))
    s.links.splice(i, 1)
    s.nodes.splice(i < s.links.length / 2 ? i : i + 1, 1)
    s.grab = -1
    const n = s.links.length
    if (!n) for (let k = 0; k < 90; k++) scrap(x, y, colors[k % colors.length] ?? COLORS[0], rand(0.15, 0.34), rand(-420, 420), rand(-460, 60))
    setLeft(n)
    setShownLeft((d) => max(0, d - 1))
    onTear?.(n)
  }

  const draw = ({ ctx, w, h, dt, t, pointer, reduced }: Frame) => {
    if (w < 60) return false
    const base = h - DROP
    const y0 = base - 5
    const x0 = 12
    const x1 = w - 12
    const span = x1 - x0
    if (s.want >= 0) {
      const n = s.want
      s.want = -1
      s.links = Array.from({ length: n }, (_, i) => i)
      s.nodes = []
      s.w = 0
      setLeft(n)
    }
    const n = s.links.length
    // a long chain is made of smaller loops, so it always fits
    const step = min(linkSize * 0.66, (span * 1.12) / max(1, n))
    const size = step / 0.66
    const string = max(6, (span * 1.13 - n * step) / 2)
    if (s.w !== w && n) {
      s.w = w
      s.string = string
      s.nodes = Array.from({ length: n + 1 }, (_, i) => {
        const u = (i + 1) / (n + 2)
        const x = x0 + span * u
        const y = y0 + sin(u * Math.PI) * span * 0.2
        return { x, y, ox: x, oy: y }
      })
    }
    s.string += (string - s.string) * (1 - exp(-5 * dt))

    const { x: px, y: py } = pointer
    if (pointer.down && !s.down) {
      s.grab = near(px, py)
      s.gx = px
      s.gy = py
    }
    if (!pointer.down) {
      s.grab = -1
      for (const p of s.scraps) {
        if (p.held) {
          p.held = false
          p.vx = clamp(pointer.vx, -500, 500)
          p.vy = clamp(pointer.vy, -500, 300)
        }
      }
    }
    s.down = pointer.down

    let busy = s.grab >= 0
    if (n) {
      const q = 1 / 120
      const steps = reduced ? 60 : clamp(round(dt / q), 1, 6)
      const over = !reduced && s.grab < 0 && pointer.inside
      for (let k = 0; k < steps; k++) {
        for (const p of s.nodes) {
          const keep = reduced ? 0.8 : 0.982
          const vx = clamp((p.x - p.ox) * keep, -5, 5)
          const vy = clamp((p.y - p.oy) * keep, -5, 5)
          p.ox = p.x
          p.oy = p.y
          p.x += vx
          p.y = max(y0, p.y + vy + 1500 * q * q)
          // brushing past sets it swaying
          if (over && hypot(p.x - px, p.y - py) < size) {
            p.x += clamp(pointer.vx, -900, 900) * q * 0.08
            p.y += clamp(pointer.vy, -900, 900) * q * 0.08
          }
        }
        for (let it = 0; it < 24; it++) {
          for (const [p, ax] of [[s.nodes[0], x0], [s.nodes[n], x1]] as const) {
            const dx = p.x - ax
            const dy = p.y - y0
            const d = hypot(dx, dy) || 1
            if (d > s.string) {
              p.x = ax + (dx / d) * s.string
              p.y = y0 + (dy / d) * s.string
            }
          }
          if (s.grab >= 0) {
            for (const p of [s.nodes[s.grab], s.nodes[s.grab + 1]]) {
              p.x += (px - p.x) * 0.3
              p.y += (py - p.y) * 0.3
            }
          }
          for (let i = 0; i < n; i++) {
            const a = s.nodes[i]
            const b = s.nodes[i + 1]
            const dx = b.x - a.x
            const dy = b.y - a.y
            const d = hypot(dx, dy) || 1
            const e = ((d - step) / d) * (d > step ? 0.5 : 0.2)
            a.x += dx * e
            a.y += dy * e
            b.x -= dx * e
            b.y -= dy * e
          }
        }
      }
      let speed = 0
      for (const p of s.nodes) speed = max(speed, abs(p.x - p.ox) + abs(p.y - p.oy))
      if (speed > 0.035 || abs(string - s.string) > 0.5) busy = true
      if (s.grab >= 0 && hypot(px - s.gx, py - s.gy) > PULL) tear(s.grab, true)
    }

    /* ---- paint ---- */
    ctx.clearRect(0, 0, w, h)
    const N = s.links.length
    const nodes = s.nodes
    ctx.lineCap = 'round'
    if (N) {
      ctx.strokeStyle = 'rgba(205,190,160,.85)'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(x0, y0)
      ctx.lineTo(nodes[0].x, nodes[0].y)
      ctx.moveTo(x1, y0)
      ctx.lineTo(nodes[N].x, nodes[N].y)
      ctx.stroke()
      // the far side of every loop, then the near side, so they pass through each other
      for (const front of [false, true]) {
        for (let i = 0; i < N; i++) {
          const a = nodes[i]
          const b = nodes[i + 1]
          ctx.save()
          ctx.translate((a.x + b.x) / 2, (a.y + b.y) / 2)
          ctx.rotate(atan2(b.y - a.y, b.x - a.x))
          loop(ctx, size, colors[s.links[i] % colors.length] ?? COLORS[0], front, i % 2 > 0)
          ctx.restore()
        }
      }
    }
    // the tag hangs from the middle
    const mid = N ? nodes[(N + 1) >> 1] : { x: w / 2, y: y0 + 18, ox: 0 }
    if (!N) {
      ctx.strokeStyle = 'rgba(205,190,160,.85)'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(mid.x, y0)
      ctx.lineTo(mid.x, mid.y)
      ctx.stroke()
    }
    ctx.save()
    ctx.translate(mid.x, mid.y + (N ? size * 0.3 : 0))
    if (N) ctx.rotate(clamp((mid.ox - mid.x) * 0.12, -0.5, 0.5))
    tag(ctx, N ? String(N) : doneText, N ? unit : '')
    ctx.restore()

    for (let i = s.scraps.length - 1; i >= 0; i--) {
      const p = s.scraps[i]
      if (p.held) {
        p.x = px
        p.y = py
        p.a += (0.4 - p.a) * 0.2
        busy = busy || !reduced
      } else {
        busy = true
        if (reduced) p.y = h
        // paper: it slides from side to side as it falls
        const drag = exp(-(p.size === 1 ? 2.6 : 2) * dt)
        p.vx = p.vx * drag + sin(t * 4.2 + p.va) * 420 * dt
        p.vy = p.vy * drag + 330 * dt
        p.x += p.vx * dt
        p.y += p.vy * dt
        p.a += (p.vx * 0.022 + p.va * 0.5) * dt
      }
      if (p.y > h - 2) {
        s.scraps.splice(i, 1)
        continue
      }
      ctx.save()
      ctx.globalAlpha = p.held ? 1 : clamp((h - p.y) / 40, 0, 1)
      ctx.translate(p.x, p.y)
      ctx.rotate(p.a)
      if (p.size === 1) strip(ctx, linkSize, p.color)
      else {
        ctx.scale(1, cos(t * 7 + p.va * 3))
        ctx.fillStyle = p.color
        const z = p.size * 30
        ctx.fillRect(-z / 2, -z / 3, z, z * 0.66)
      }
      ctx.restore()
    }
    return reduced ? s.scraps.some((p) => !p.held) : busy
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)
  useGrab(ref, (x, y) => near(x, y) >= 0, enabled)

  useEffect(() => {
    s.want = s.full = full
    s.scraps = []
    setShownLeft(requested)
    wake()
  }, [days, date, resetKey, enabled, requested])

  // A new day has begun. Loops that are already torn off stay off.
  useEffect(() => {
    if (full === s.full) return
    if (s.want >= 0 || full > s.full) s.want = full
    else if (s.links.length > full) {
      s.links.length = full
      s.nodes.length = full + 1
      s.grab = -1
      setLeft(full)
    }
    s.full = full
    wake()
  }, [full])

  return (
    <AnticHost canvasRef={ref} bleed={[0, 0, DROP, 0]} className={className} style={style}>
      {children}
      {enabled && (
        <button
          type="button"
          disabled={!left}
          onClick={() => {
            if (s.links.length) tear(s.links.length - 1, false)
            wake()
          }}
          style={{ position: 'absolute', left: 'calc(50% - 32px)', bottom: -8, width: 64, height: 4, padding: 0, border: 0, background: 'none', pointerEvents: 'none' }}
          aria-label={shownLeft ? `${shownLeft} ${unit}. Tear off a loop` : doneText}
        />
      )}
    </AnticHost>
  )
}

/** One paper loop lying along x. Every other one is turned, so it is seen edge on. */
function loop(ctx: CanvasRenderingContext2D, size: number, color: string, front: boolean, turned: boolean) {
  const rx = size * 0.52
  const ry = size * (turned ? 0.2 : 0.42)
  const wide = size * (turned ? 0.3 : 0.2)
  const dir = front ? [0, Math.PI] : [Math.PI, TAU]
  const arc = (y: number, r = ry) => {
    ctx.beginPath()
    ctx.ellipse(0, y, rx, r, 0, dir[0], dir[1])
    ctx.stroke()
  }
  ctx.lineCap = 'butt'
  ctx.lineWidth = wide + 1.5
  ctx.strokeStyle = 'rgba(0,0,0,.28)'
  arc(0)
  ctx.lineWidth = wide
  ctx.strokeStyle = color
  arc(0)
  if (!front) {
    // the inside of the paper, in shade
    ctx.strokeStyle = 'rgba(20,10,40,.42)'
    arc(0)
    return
  }
  const g = ctx.createLinearGradient(-rx, 0, rx, 0)
  g.addColorStop(0, 'rgba(0,0,0,.35)')
  g.addColorStop(0.35, 'rgba(255,255,255,.3)')
  g.addColorStop(0.65, 'rgba(255,255,255,0)')
  g.addColorStop(1, 'rgba(0,0,0,.35)')
  ctx.strokeStyle = g
  arc(0)
}

/** A loop that has been torn open: a curl of paper with a ragged end. */
function strip(ctx: CanvasRenderingContext2D, size: number, color: string) {
  const r = size * 0.42
  ctx.lineCap = 'butt'
  ctx.lineWidth = size * 0.3
  for (const c of [color, 'rgba(20,10,40,.35)']) {
    ctx.strokeStyle = c
    ctx.beginPath()
    ctx.arc(0, 0, r, 3.4, 5.6)
    ctx.stroke()
  }
  ctx.strokeStyle = color
  ctx.beginPath()
  ctx.arc(0, 0, r, -0.2, 3.5)
  ctx.stroke()
  const g = ctx.createLinearGradient(-r, 0, r, 0)
  g.addColorStop(0, 'rgba(0,0,0,.3)')
  g.addColorStop(0.4, 'rgba(255,255,255,.3)')
  g.addColorStop(1, 'rgba(0,0,0,.2)')
  ctx.strokeStyle = g
  ctx.stroke()
  // white where the paper tore
  ctx.fillStyle = '#fff'
  ctx.save()
  ctx.rotate(-0.2)
  ctx.beginPath()
  for (let i = 0; i <= 6; i++) ctx.lineTo(r + (i / 6 - 0.5) * size * 0.3, i % 2 ? -4 : -1)
  ctx.lineTo(r + size * 0.15, 1)
  ctx.lineTo(r - size * 0.15, 1)
  ctx.fill()
  ctx.restore()
}

/** The card tag with the count on it, hanging from the origin. */
function tag(ctx: CanvasRenderingContext2D, big: string, small: string) {
  ctx.font = '800 21px system-ui,sans-serif'
  ctx.textAlign = 'center'
  const half = max(24, ctx.measureText(big).width / 2 + 13)
  const tall = small ? 48 : 38
  ctx.beginPath()
  ctx.moveTo(-half + 9, 3)
  ctx.lineTo(half - 9, 3)
  ctx.lineTo(half, 13)
  ctx.lineTo(half, tall + 5)
  ctx.lineTo(-half, tall + 5)
  ctx.lineTo(-half, 13)
  ctx.closePath()
  ctx.shadowColor = 'rgba(0,0,0,.45)'
  ctx.shadowBlur = 8
  ctx.shadowOffsetY = 3
  ctx.fillStyle = '#ead8b4'
  ctx.fill()
  ctx.shadowColor = 'transparent'
  ctx.strokeStyle = 'rgba(120,80,30,.45)'
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.fillStyle = '#6b4a22'
  ctx.beginPath()
  ctx.arc(0, 9, 2.6, 0, TAU)
  ctx.fill()
  ctx.fillStyle = '#43290c'
  ctx.fillText(big, 0, 34)
  ctx.font = '600 10px system-ui,sans-serif'
  ctx.fillText(small, 0, 47)
}

/** A press that lands on the toy is the toy's: no text selection and no scrolling. */
function useGrab(ref: RefObject<HTMLCanvasElement | null>, hit: (x: number, y: number) => unknown, enabled: boolean) {
  const latest = useRef(hit)
  latest.current = hit
  useEffect(() => {
    const canvas = ref.current
    if (!canvas || !enabled) return
    const root = document.documentElement
    const events = ['mousedown', 'mousemove', 'touchstart'] as const
    const on = (e: MouseEvent | TouchEvent) => {
      const p = 'touches' in e ? e.touches[0] : e
      const r = canvas.getBoundingClientRect()
      const over = latest.current(p.clientX - r.left, p.clientY - r.top)
      if (e.type === 'mousemove') root.style.cursor = over ? 'grab' : ''
      else if (over && !isCovered(e, canvas)) e.preventDefault()
    }
    for (const type of events) window.addEventListener(type, on, { passive: false })
    return () => {
      for (const type of events) window.removeEventListener(type, on)
      root.style.cursor = ''
    }
  }, [enabled, ref])
}
