import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, TAU, clamp, lerp, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'

export interface SusanItem {
  label: string
  href: string
  /** A character or emoji served under the lid. */
  icon: string
}

export interface BrowseLazySusanProps extends AnticProps {
  /** Your "no results" message, shown above the table. */
  children?: ReactNode
  /** Categories to browse. Four to eight. */
  items?: SusanItem[]
  /** Words before the category on the link. Default `"Browse"`. */
  linkText?: string
  /** Called when a category stops at the front. */
  onPick?: (item: SusanItem) => void
  /** Wood colour. Default `"#b9783f"`. */
  woodColor?: string
  /** Lid colour. Default `"#d5dce8"`. */
  lidColor?: string
  /** Link button colour. Default `"#ffd166"`. */
  linkColor?: string
  /** How long it spins, 0.3 to 3. Default 1. */
  spin?: number
  className?: string
  style?: CSSProperties
}

const ITEMS: SusanItem[] = [
  { label: 'Bread', href: '/bread', icon: '🥐' },
  { label: 'Noodles', href: '/noodles', icon: '🍜' },
  { label: 'Fruit', href: '/fruit', icon: '🍓' },
  { label: 'Cake', href: '/cake', icon: '🍰' },
  { label: 'Tacos', href: '/tacos', icon: '🌮' },
  { label: 'Cheese', href: '/cheese', icon: '🧀' },
]
const HEIGHT = 206
const FRONT = Math.PI / 2

/**
 * A lazy susan of covered dishes for a search that found nothing. Spin it:
 * dishes slide out as it whirls, and when it stops the front lid lifts off
 * to show a category, with a link to browse it.
 */
export function BrowseLazySusan({
  children,
  items = ITEMS,
  linkText = 'Browse',
  onPick,
  woodColor = '#b9783f',
  lidColor = '#d5dce8',
  linkColor = '#ffd166',
  spin = 1,
  className,
  style,
  ...schedule
}: BrowseLazySusanProps) {
  const enabled = useEnabled(schedule)
  const [front, setFront] = useState(0)
  const n = Math.max(1, items.length)
  const s = useRef({ a: FRONT, v: 0, held: false, last: 0, dv: 0, lids: [] as number[], picked: -1, goal: NaN, moved: 0, out: 0, x: 0, cy: 0, rx: 0, ry: 0, was: [0, 0] }).current

  const draw = ({ ctx, w, h, dt, t, pointer, reduced }: Frame) => {
    const cx = w / 2
    const rx = Math.min(w * 0.4, 230)
    const ry = rx * 0.32
    const cy = h - 60 - ry
    Object.assign(s, { rx, ry, cy, x: cx })
    const step = TAU / n
    let busy = s.held
    if (s.held) {
      const now = Math.atan2((pointer.y - cy) / ry, (pointer.x - cx) / rx)
      let d = now - s.last
      d -= Math.round(d / TAU) * TAU
      s.last = now
      d = clamp(d, -0.9, 0.9)
      s.a += d
      s.moved += Math.abs(d)
      s.dv = lerp(s.dv, d / Math.max(dt, 0.008), 0.35)
      s.v = clamp(s.dv, -22, 22)
      s.goal = NaN
    } else {
      const near = Number.isNaN(s.goal) ? Math.round((FRONT - s.a) / step) : s.goal
      const home = FRONT - near * step
      if (Math.abs(s.v) > 1.4 && Number.isNaN(s.goal)) {
        s.v *= Math.exp((-dt * 0.75) / spin)
        busy = true
      } else {
        // it clicks round to the nearest dish
        s.v += ((home - s.a) * 60 - s.v * 11) * dt
        if (reduced) {
          s.a = home
          s.v = 0
        }
        const rest = Math.abs(home - s.a) < 0.004 && Math.abs(s.v) < 0.03
        if (!rest) busy = true
        else {
          s.goal = NaN
          const i = ((near % n) + n) % n
          if (s.picked !== i) {
            s.picked = i
            setFront(i)
            if (items[i]) onPick?.(items[i])
          }
        }
      }
      s.a += s.v * dt
    }
    if (Math.abs(s.v) > 1.2 || s.held) s.picked = -1
    const want = clamp((Math.abs(s.v) - 5) / 14, 0, 1)
    s.out = reduced ? 0 : lerp(s.out, want, 1 - Math.exp(-dt * 5))
    if (Math.abs(s.out - want) > 0.004) busy = true

    ctx.clearRect(0, 0, w, h)
    // table shadow, edge and top
    ctx.fillStyle = 'rgba(0,0,0,.4)'
    ctx.beginPath()
    ctx.ellipse(cx, cy + 26, rx * 0.98, ry * 0.98, 0, 0, TAU)
    ctx.fill()
    const wood = (y: number, k: number, shade: string) => {
      ctx.beginPath()
      ctx.ellipse(cx, y, rx * k, ry * k, 0, 0, TAU)
      ctx.fillStyle = woodColor
      ctx.fill()
      ctx.fillStyle = shade
      ctx.fill()
    }
    for (let i = 14; i > 0; i -= 2) wood(cy + i, 1, 'rgba(30,10,0,.42)')
    const g = ctx.createLinearGradient(cx - rx, cy - ry, cx + rx, cy + ry)
    g.addColorStop(0, 'rgba(255,255,255,.35)')
    g.addColorStop(0.5, 'rgba(255,255,255,0)')
    g.addColorStop(1, 'rgba(40,14,0,.35)')
    ctx.beginPath()
    ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU)
    ctx.fillStyle = woodColor
    ctx.fill()
    ctx.fillStyle = g
    ctx.fill()
    // grain and planks turn with it
    ctx.save()
    ctx.clip()
    ctx.translate(cx, cy)
    ctx.scale(1, ry / rx)
    ctx.rotate(s.a)
    ctx.strokeStyle = 'rgba(60,25,5,.35)'
    for (let i = -4; i <= 4; i++) {
      ctx.lineWidth = i % 2 ? 1.2 : 2.6
      ctx.beginPath()
      ctx.moveTo(-rx, i * rx * 0.22)
      ctx.quadraticCurveTo(0, i * rx * 0.22 + (i % 3) * 7, rx, i * rx * 0.22)
      ctx.stroke()
    }
    ctx.restore()
    ctx.strokeStyle = 'rgba(255,255,255,.3)'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.ellipse(cx, cy, rx * 0.985, ry * 0.97, 0, 0, TAU)
    ctx.stroke()
    ctx.fillStyle = 'rgba(40,14,0,.5)'
    ctx.beginPath()
    ctx.ellipse(cx, cy, rx * 0.09, ry * 0.09, 0, 0, TAU)
    ctx.fill()

    // back to front
    const size = clamp((rx * 2.1) / Math.max(5, n), 34, 74)
    const order = items.map((_, i) => i).sort((p, q) => Math.sin(s.a + p * step) - Math.sin(s.a + q * step))
    for (const i of order) {
      const a = s.a + i * step
      const r = 0.7 + s.out * 0.24
      const k = 0.8 + 0.28 * Math.sin(a)
      const x = cx + Math.cos(a) * rx * r
      const y = cy + Math.sin(a) * ry * r
      const open = s.picked === i ? 1 : 0
      const now = (s.lids[i] ??= 0)
      s.lids[i] = reduced ? open : lerp(now, open, 1 - Math.exp(-dt * (open ? 7 : 16)))
      if (Math.abs(s.lids[i] - open) > 0.004) busy = true
      ctx.save()
      ctx.translate(x, y)
      ctx.scale(k, k)
      // a fast spin rattles the lids and leans them outwards
      const lean = Math.cos(a) * s.out * 0.3 + Math.sin(t * 50 + i) * s.out * 0.05
      dish(ctx, size, items[i].icon, s.lids[i], lean, lidColor)
      ctx.restore()
    }
    s.lids.length = n
    return !reduced && busy
  }
  const { ref, wake } = useAnticCanvas(draw, enabled)

  const go = (d: number) => {
    const step = TAU / n
    const near = Number.isNaN(s.goal) ? Math.round((FRONT - s.a) / step) : s.goal
    s.goal = near + d
    s.picked = -1
    wake()
  }
  useEffect(() => () => void (s.held = false), [])
  const it = items[front % n]

  return (
    <AnticHost canvasRef={ref} className={className} style={{ textAlign: 'center', ...style }}>
      {children}
      <div
        role="group"
        aria-label="Lazy susan of categories. Left and right arrows turn it"
        tabIndex={enabled ? 0 : undefined}
        onKeyDown={(e) => {
          const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
          if (!d) return
          e.preventDefault()
          go(d)
        }}
        onPointerDown={(e) => {
          if (e.button || !enabled) return
          const c = ref.current!.getBoundingClientRect()
          const u = (e.clientX - c.left - s.x) / s.rx
          const v = (e.clientY - c.top - s.cy) / s.ry
          if (Math.abs(u) > 1.15 || v > 1.5 || v < -2) return
          e.currentTarget.setPointerCapture(e.pointerId)
          s.last = Math.atan2(v, u)
          s.held = true
          s.was = [s.a, s.picked]
          s.moved = s.dv = 0
          wake()
        }}
        onPointerCancel={() => {
          // the page scrolls instead: no spin, no tap and no new pick
          ;[s.a, s.picked] = s.was
          s.v = 0
          s.moved = 1
        }}
        onLostPointerCapture={() => {
          s.held = false
          // a tap brings that dish round to the front
          if (s.moved < 0.03) {
            let d = Math.round((s.last - FRONT) / (TAU / n))
            if (d > n / 2) d -= n
            if (d < -n / 2) d += n
            if (d) go(d)
          }
          wake()
        }}
        style={{ height: HEIGHT, cursor: 'grab', touchAction: 'pan-y', userSelect: 'none', WebkitUserSelect: 'none' }}
      />
      {it && (
        <a
          href={it.href}
          aria-live="polite"
          style={{ position: 'relative', zIndex: 2, display: 'inline-block', padding: '9px 20px', borderRadius: 22, background: linkColor, color: '#1c1408', font: '700 15px system-ui,sans-serif', textDecoration: 'none', minWidth: 150, boxSizing: 'border-box' }}
        >
          {linkText} {it.label}
        </a>
      )}
    </AnticHost>
  )
}

/** A plate with a domed lid, standing on (0,0). `up` lifts the lid off. */
function dish(ctx: CanvasRenderingContext2D, d: number, icon: string, up: number, lean: number, color: string) {
  const r = d / 2
  ctx.fillStyle = 'rgba(0,0,0,.35)'
  ctx.beginPath()
  ctx.ellipse(0, 4, r * 1.2, r * 0.4, 0, 0, TAU)
  ctx.fill()
  for (const [y, k, c] of [[2, 1.16, '#aab3c2'], [0, 1.14, '#f7f8fb'], [-0.5, 0.86, '#dfe4ec']] as const) {
    ctx.fillStyle = c
    ctx.beginPath()
    ctx.ellipse(0, y, r * k, r * k * 0.34, 0, 0, TAU)
    ctx.fill()
  }
  if (up > 0.05) {
    ctx.save()
    ctx.translate(0, -r * 0.62)
    ctx.scale(0.6 + up * 0.5, 0.6 + up * 0.5)
    ctx.font = `${d * 0.82}px system-ui,"Apple Color Emoji","Segoe UI Emoji",sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#333'
    ctx.fillText(icon, 0, 2)
    ctx.restore()
  }
  ctx.save()
  ctx.translate(up * r * 1.5, -up * r * 1.9)
  ctx.rotate(up * 0.55 + lean)
  const dome = () => {
    ctx.beginPath()
    ctx.moveTo(-r, 0)
    ctx.bezierCurveTo(-r, -r * 1.25, r, -r * 1.25, r, 0)
    ctx.ellipse(0, 0, r, r * 0.3, 0, 0, Math.PI)
  }
  const g = ctx.createLinearGradient(-r, 0, r, 0)
  ;[[0, 'rgba(20,28,48,.45)'], [0.2, 'rgba(255,255,255,.25)'], [0.33, 'rgba(255,255,255,.95)'], [0.46, 'rgba(255,255,255,.1)'], [0.75, 'rgba(20,28,48,.35)'], [0.92, 'rgba(255,255,255,.25)'], [1, 'rgba(20,28,48,.4)']].forEach(([o, c]) => g.addColorStop(o as number, c as string))
  for (const f of [color, g]) {
    ctx.fillStyle = f
    dome()
    ctx.fill()
    ctx.beginPath()
    ctx.arc(0, -r * 1.02, r * 0.14, 0, TAU)
    ctx.fill()
  }
  ctx.strokeStyle = 'rgba(255,255,255,.7)'
  ctx.lineWidth = 1.6
  ctx.beginPath()
  ctx.ellipse(0, 0, r, r * 0.3, 0, 0.1, Math.PI - 0.1)
  ctx.stroke()
  ctx.restore()
}
