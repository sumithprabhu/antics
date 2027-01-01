import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, clamp, prefersReducedMotion, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'

export interface CoinDropIntoTotalProps extends AnticProps {
  /** The total. When it grows, coins drop in and the figure climbs as they land. */
  total?: number
  /** Draws the figure. The default is a big plain number. */
  children?: (shown: number) => ReactNode
  /** Text before the default figure. Default `"$"`. */
  prefix?: string
  /** CSS selector of the element the coins come from, for example the newest order. */
  source?: string
  /** What one coin is worth. Default 10. */
  coinValue?: number
  /** Most coins for one change. Default 14. */
  maxCoins?: number
  /** Coin colour. Default `"#f7c03c"`. */
  color?: string
  /** Coin size in px. Default 30. */
  size?: number
  /** Called when the last coin of a batch is in. */
  onSettled?: () => void
  className?: string
  style?: CSSProperties
}

interface Coin {
  x: number
  y: number
  vx: number
  vy: number
  /** Seconds before it sets off. */
  wait: number
  flip: number
  spin: number
  /** Counts towards the total when it lands. */
  worth: boolean
}
interface Glint {
  x: number
  y: number
  vx: number
  vy: number
  age: number
}

const TOP = 300
const SIDE = 90
const G = 1500
const { abs, cos, min, max, PI, sin, sqrt } = Math

/**
 * A money box around your total. Every new order sends a shower of coins
 * through the slot, and the figure climbs with each one. Tap the box and the
 * coins inside jump out and rattle back in.
 */
export function CoinDropIntoTotal({
  total = 0,
  children,
  prefix = '$',
  source,
  coinValue = 10,
  maxCoins = 14,
  color = '#f7c03c',
  size = 30,
  onSettled,
  className,
  style,
  ...schedule
}: CoinDropIntoTotalProps) {
  const enabled = useEnabled(schedule)
  const [shown, setShown] = useState(total)
  const body = useRef<HTMLDivElement | null>(null)
  const s = useRef({ coins: [] as Coin[], glints: [] as Glint[], seen: total, shown: total, dip: 0, vd: 0 }).current

  const draw = ({ ctx, w, h, dt, reduced }: Frame) => {
    ctx.clearRect(0, 0, w, h)
    const R = size / 2
    const cx = w / 2
    s.vd += (-s.dip * 520 - s.vd * 15) * dt
    s.dip = reduced ? 0 : clamp(s.dip + s.vd * dt, -9, 16)
    const lip = TOP + s.dip
    const wide = R * 2 + 14
    if (body.current) body.current.style.transform = abs(s.dip) > 0.05 ? `translateY(${s.dip.toFixed(2)}px) scale(${(1 + s.dip * 0.0022).toFixed(4)},${(1 - s.dip * 0.004).toFixed(4)})` : ''

    /* back of the slot */
    ctx.fillStyle = 'rgba(0,0,0,.75)'
    ctx.beginPath()
    ctx.roundRect(cx - wide / 2, lip - 5, wide, 11, 5.5)
    ctx.fill()

    ctx.save()
    // coins vanish into the slot
    ctx.beginPath()
    ctx.rect(0, 0, w, lip + 1)
    ctx.clip()
    let landed = 0
    for (let i = s.coins.length - 1; i >= 0; i--) {
      const c = s.coins[i]
      if ((c.wait -= dt) > 0) continue
      c.vy += G * dt
      c.x += c.vx * dt
      c.y += c.vy * dt
      c.flip += c.spin * dt
      const left = c.vy > 0 ? max(0, lip - c.y) : 1e3
      // it lines up with the slot on the way down
      if (left < 90) {
        c.x += (cx - c.x) * min(1, dt * 16)
        c.flip += (Math.round(c.flip / PI) * PI - c.flip) * min(1, dt * 14)
      }
      if (c.y > lip + R + 2) {
        s.coins.splice(i, 1)
        s.vd += 95
        for (let k = 0; k < 6 && s.glints.length < 60; k++) s.glints.push({ x: cx + rand(-wide / 2, wide / 2), y: lip - 3, vx: rand(-90, 90), vy: rand(-230, -70), age: 0 })
        if (c.worth) landed++
        continue
      }
      coin(ctx, c.x, c.y, R, c.flip)
    }
    ctx.restore()
    if (landed) {
      const rest = s.coins.filter((c) => c.worth).length
      s.shown += ((s.seen - s.shown) * landed) / (rest + landed)
      if (!rest) {
        s.shown = s.seen
        onSettled?.()
      }
      setShown(s.shown)
    }

    /* brass lip in front */
    ctx.lineWidth = 3
    ctx.strokeStyle = color
    ctx.beginPath()
    ctx.roundRect(cx - wide / 2, lip - 5, wide, 11, 5.5)
    ctx.stroke()
    ctx.strokeStyle = 'rgba(255,255,255,.55)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(cx - wide / 2 + 6, lip - 6)
    ctx.lineTo(cx + wide / 2 - 6, lip - 6)
    ctx.stroke()

    ctx.strokeStyle = color
    ctx.lineCap = 'round'
    ctx.lineWidth = 2
    for (let i = s.glints.length - 1; i >= 0; i--) {
      const g = s.glints[i]
      g.age += dt * 2.6
      if (g.age > 1) {
        s.glints.splice(i, 1)
        continue
      }
      g.vy += 500 * dt
      g.x += g.vx * dt
      g.y += g.vy * dt
      ctx.globalAlpha = 1 - g.age
      ctx.beginPath()
      ctx.moveTo(g.x, g.y)
      ctx.lineTo(g.x - g.vx * 0.03, g.y - g.vy * 0.03)
      ctx.stroke()
    }
    ctx.globalAlpha = 1
    return s.coins.length + s.glints.length > 0 || abs(s.dip) + abs(s.vd) > 0.1
  }

  /** A milled coin turning over: a dark edge, a face and a rim. */
  const coin = (ctx: CanvasRenderingContext2D, x: number, y: number, R: number, flip: number) => {
    const k = cos(flip)
    const f = max(0.1, abs(k))
    const edge = sin(flip) * R * 0.2 * (k < 0 ? -1 : 1)
    ctx.save()
    ctx.translate(x, y)
    const face = (dx: number, r: number, fill: string) => {
      ctx.fillStyle = fill
      ctx.beginPath()
      ctx.ellipse(dx, 0, r * f, r, 0, 0, 7)
      ctx.fill()
    }
    face(edge, R, color)
    face(edge, R, 'rgba(90,40,0,.55)')
    face(0, R, color)
    face(0, R * 0.8, 'rgba(120,60,0,.28)')
    face(0, R * 0.72, color)
    ctx.scale(f, 1)
    ctx.fillStyle = 'rgba(120,60,0,.5)'
    ctx.beginPath()
    for (let i = 0; i < 10; i++) {
      const r = R * (i % 2 ? 0.2 : 0.46)
      ctx.lineTo(sin((i * PI) / 5) * r, -cos((i * PI) / 5) * r)
    }
    ctx.fill()
    const g = ctx.createLinearGradient(-R, -R, R, R)
    g.addColorStop(0.15, 'rgba(255,255,255,0)')
    g.addColorStop(0.38, 'rgba(255,255,255,.75)')
    g.addColorStop(0.5, 'rgba(255,255,255,0)')
    g.addColorStop(1, 'rgba(100,45,0,.35)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(0, 0, R, 0, 7)
    ctx.fill()
    ctx.restore()
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)

  /** Sends coins from (x, y) so that each comes down on the slot. */
  const toss = (n: number, x: number, y: number, up: number, worth: boolean, gap: number) => {
    for (let i = 0; i < n; i++) {
      const vy = -up * rand(0.75, 1.1)
      const x0 = x + (worth ? rand(-60, 60) : rand(-8, 8))
      // time until it is back down at the slot
      const T = (-vy + sqrt(vy * vy + 2 * G * max(10, TOP - y))) / G
      const cx = (ref.current?.clientWidth ?? 0) / 2
      const loose = worth ? 0 : rand(-50, 50)
      s.coins.push({ x: x0, y, vx: (cx - x0 + loose) / T, vy, wait: i * gap, flip: rand(0, 6), spin: rand(9, 16), worth })
    }
    wake()
  }

  useEffect(() => {
    const was = s.seen
    s.seen = total
    const canvas = ref.current
    if (total === was) return
    if (total < was || !enabled || !canvas || prefersReducedMotion()) {
      s.coins = s.coins.filter((c) => !c.worth)
      s.shown = total
      setShown(total)
      return
    }
    const c = canvas.getBoundingClientRect()
    const from = find(source)?.getBoundingClientRect()
    const n = clamp(Math.round((total - was) / max(0.01, coinValue)), 1, max(1, maxCoins))
    toss(n, from ? clamp(from.left - c.left + from.width / 2, 20, c.width - 20) : c.width / 2, from ? clamp(from.top - c.top + from.height / 2, 20, TOP - 20) : 40, from ? 330 : 0, true, 0.085)
  }, [total, enabled])
  useEffect(() => {
    const el = body.current
    return () => {
      if (el) el.style.transform = ''
    }
  }, [enabled])

  const decimals = Number.isInteger(total) ? 0 : Math.min(20, (String(total).split('.')[1] ?? '').length)
  const figure = Number(shown.toFixed(decimals))
  const formatted = figure.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
  return (
    <AnticHost canvasRef={ref} bleed={[TOP, SIDE, 30, SIDE]} className={className} style={style}>
      <div ref={body} style={{ transformOrigin: '50% 100%' }}>
        {children ? children(figure) : <span style={{ fontSize: 34, fontWeight: 750, fontVariantNumeric: 'tabular-nums' }}>{prefix + formatted}</span>}
      </div>
      {enabled && (
        <button
          type="button"
          aria-label="Shake the money box"
          onClick={() => {
            if (prefersReducedMotion() || s.coins.length > 24) return
            s.vd = 260
            toss(6, (ref.current?.clientWidth ?? 0) / 2, TOP - 2, 520, false, 0.03)
          }}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', padding: 0, border: 0, background: 'none', cursor: 'pointer', borderRadius: 14, touchAction: 'manipulation' }}
        />
      )}
    </AnticHost>
  )
}

/** A selector that is empty or half typed must not throw. */
function find(selector?: string) {
  try {
    return selector ? document.querySelector(selector) : null
  } catch {
    return null
  }
}
