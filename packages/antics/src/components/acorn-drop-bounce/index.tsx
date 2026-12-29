import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, TAU, clamp, pick, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'
import { isPrimaryPress } from '../../core/press'

export interface AcornDropBounceProps extends AnticProps {
  /** A navbar with some page under it. The oak branch grows along the first element. */
  children: ReactNode
  /** Which elements inside are solid. Default: each direct child. */
  solids?: string
  /** Acorns on the branch. Default 7. */
  count?: number
  /** Acorn size, 1 is normal. */
  size?: number
  /** Nut colour. */
  color?: string
  /** Cap colour. */
  capColor?: string
  /** Oak leaf colours. */
  leafColors?: string[]
  /** Bounciness, 0 to 0.9. Default 0.55. */
  bounce?: number
  /** Seconds until a picked acorn has grown back. Default 3. */
  regrow?: number
  className?: string
  style?: CSSProperties
}

interface Acorn {
  x: number
  y: number
  vx: number
  vy: number
  a: number
  va: number
  /** Place on the branch, or -1 once it has come off. */
  twig: number
  /** 0..1 as it grows. */
  grow: number
  rest: boolean
  /** Seconds it has hardly moved. */
  calm: number
  held: boolean
}
interface Leaf {
  x: number
  y: number
  a: number
  t: number
  color: string
}
interface Box {
  l: number
  r: number
  t: number
  b: number
}

const TOP = 30
const SIDE = 46
const BELOW = 60
const MAX = 32
const { sin, cos, min, max, hypot, abs, round } = Math

/**
 * An oak branch runs under your navbar, heavy with acorns. Pick one and throw
 * it, or shake the branch to bring them all down. They bounce off the things
 * on your page, knock into each other, roll and drop off the ends.
 */
export function AcornDropBounce({
  children,
  solids,
  count = 7,
  size = 1,
  color = '#c98a3d',
  capColor = '#6f4a2a',
  leafColors = ['#d9622b', '#e8a33a', '#a8432a', '#c7b13f'],
  bounce = 0.55,
  regrow = 3,
  className,
  style,
  ...schedule
}: AcornDropBounceProps) {
  const enabled = useEnabled(schedule)
  const host = useRef<HTMLDivElement | null>(null)
  const s = useRef({
    list: [] as Acorn[],
    leaves: [] as Leaf[],
    boxes: [] as Box[],
    /** How hard the branch is shaking, 0..1. */
    shake: 0,
    started: 0,
    qx: -1e4,
    qy: 0,
    cursor: '',
  }).current
  const R = 9 * size
  const n = clamp(round(count), 1, 14)
  const paint = leafColors.length ? leafColors : ['#d9622b']

  /** Where acorn `i` hangs. */
  const twig = (i: number): [number, number] => {
    const b = s.boxes[0]
    const u = (i + 0.5) / n
    return [b.l + (b.r - b.l) * u, b.b + (17 + 8 * sin(i * 2.4)) * size + sin(u * 9) * 3]
  }
  const reachable = (x: number, y: number) => s.list.find((o) => o.grow > 0.6 && hypot(x - o.x, y - o.y) < R * 1.9)
  const onBranch = (x: number, y: number) => {
    const b = s.boxes[0]
    return !!b && x > b.l && x < b.r && y > b.b - 3 && y < b.b + 15 * size
  }
  const loosen = (o: Acorn) => {
    o.calm = 0
    o.grow = 1
    o.twig = -1
    o.rest = false
  }

  const draw = ({ ctx, canvas, w, h, dt, t, pointer, reduced }: Frame) => {
    /* the solid things */
    const el = host.current
    if (!el) return false
    const own = ':scope > :not(canvas)'
    let found = el.querySelectorAll(own)
    try {
      found = el.querySelectorAll(solids || own)
    } catch {
      // not a valid selector: keep to the direct children
    }
    const c = canvas.getBoundingClientRect()
    s.boxes = [...found].map((e) => {
      const r = e.getBoundingClientRect()
      return { l: r.left - c.left, r: r.right - c.left, t: r.top - c.top, b: r.bottom - c.top }
    })
    const { boxes, list, leaves } = s
    ctx.clearRect(0, 0, w, h)
    if (!boxes.length) return false

    /* every free twig grows a new acorn */
    for (let i = 0; i < n; i++) {
      if (list.some((o) => o.twig === i) || list.length >= MAX) continue
      list.push({ x: 0, y: 0, vx: 0, vy: 0, a: 0, va: 0, twig: i, grow: s.started < n || reduced ? 1 : 0, rest: true, calm: 0, held: false })
      s.started++
    }
    for (let i = list.length - 1; i >= 0; i--) if (list[i].twig >= n) list.splice(i, 1)

    const { x: px, y: py } = pointer
    const hot = pointer.inside && reachable(px, py)
    let held = list.find((o) => o.held)
    const want = held ? 'grabbing' : hot ? 'grab' : pointer.inside && onBranch(px, py) ? 'pointer' : ''
    if (want !== s.cursor) document.documentElement.style.cursor = s.cursor = want

    /* throw, or drop */
    if (held && !pointer.down) {
      held.held = held.rest = false
      held.vx = clamp(pointer.vx, -1300, 1300)
      held.vy = clamp(pointer.vy, -1100, 1100)
      held.va = held.vx * 0.02
      held = undefined
    }
    /* swishing past knocks loose ones along, and rattles the branch */
    const dx = px - s.qx
    const dy = py - s.qy
    const pace = s.qx < -1e3 ? 0 : hypot(dx, dy) / (dt || 0.016)
    if (pointer.inside && pace > 350 && !held) {
      for (const o of list) {
        const k = clamp(((o.x - s.qx) * dx + (o.y - s.qy) * dy) / (dx * dx + dy * dy || 1), 0, 1)
        if (o.grow < 0.6 || hypot(o.x - s.qx - dx * k, o.y - s.qy - dy * k) > R * 1.8) continue
        loosen(o)
        o.vx = clamp(pointer.vx * 0.5, -620, 620)
        o.vy = clamp(pointer.vy * 0.4, -420, 300) - 90
      }
    }
    s.qx = pointer.inside ? px : -1e4
    s.qy = py
    const shaking = s.shake
    s.shake = max(0, s.shake - dt * 1.4)
    if (shaking && !reduced) {
      for (const o of list) if (o.twig >= 0 && o.grow === 1 && Math.random() < dt * 9) loosen(o)
      if (leaves.length < 26 && Math.random() < dt * 30) leaves.push({ x: rand(boxes[0].l, boxes[0].r), y: boxes[0].b + 6, a: rand(0, TAU), t: rand(0, 9), color: pick(paint) })
    }

    let busy = shaking > 0 || !!held
    for (const o of list) {
      if (o.twig >= 0) {
        const [x, y] = twig(o.twig)
        const sway = reduced ? 0 : shaking * sin(t * 34 + o.twig * 2) * 5
        o.x = x + sway
        o.y = y + abs(sway) * 0.3
        o.a = sway * 0.06
        if (o.grow < 1) {
          o.grow = min(1, o.grow + dt / max(0.3, regrow))
          busy = true
        }
      } else if (o.held) {
        o.x += (clamp(px, R, w - R) - o.x) * min(1, dt * 34)
        o.y += (clamp(py, R, h - R) - o.y) * min(1, dt * 34)
        o.a += (0 - o.a) * min(1, dt * 8)
      } else if (!o.rest && !reduced) busy = true
    }

    /* physics in small steps, so nothing passes through anything */
    const steps = max(1, Math.ceil(dt / 0.006))
    const q = reduced ? 0 : dt / steps
    for (let k = 0; k < steps && q; k++) {
      for (const o of list) {
        if (o.twig >= 0 || o.held || o.rest) continue
        o.vy += 1250 * q
        o.x += o.vx * q
        o.y += o.vy * q
        o.a += o.va * q
        for (const b of boxes) {
          const nx = o.x - clamp(o.x, b.l, b.r)
          const ny = o.y - clamp(o.y, b.t, b.b)
          let d = hypot(nx, ny)
          if (d >= R) continue
          let ux = nx / d
          let uy = ny / d
          if (!d) {
            // let go inside something: back out through the nearest side
            const across = min(o.x - b.l, b.r - o.x)
            const down = min(o.y - b.t, b.b - o.y)
            ux = across < down ? (o.x - b.l < b.r - o.x ? -1 : 1) : 0
            uy = ux ? 0 : o.y - b.t < b.b - o.y ? -1 : 1
            d = -min(across, down)
          }
          o.x += ux * (R - d)
          o.y += uy * (R - d)
          const into = o.vx * ux + o.vy * uy
          if (into >= 0) continue
          const kick = into < -70 ? 1 + clamp(bounce, 0, 0.9) : 1
          o.vx -= into * ux * kick
          o.vy -= into * uy * kick
          if (uy < -0.7) {
            // on a top edge it rolls; an acorn is not round, so it wobbles and slows
            o.vx *= Math.exp(-1.1 * q)
            if (into < -70) o.vx += rand(-26, 26)
            o.va = o.vx / R
            if (abs(o.vx) < 7 && into > -40) {
              o.rest = true
              o.vx = o.vy = 0
            }
          }
        }
        // the sides of the canvas are soft walls
        if (o.x < R || o.x > w - R) {
          o.x = clamp(o.x, R, w - R)
          o.vx *= -0.5
        }
      }
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i]
          const b = list[j]
          if (a.twig >= 0 || b.twig >= 0 || (a.rest && b.rest)) continue
          const ex = b.x - a.x
          const ey = b.y - a.y
          const d = hypot(ex, ey)
          if (d >= R * 2 || !d) continue
          const ux = ex / d
          const uy = ey / d
          const lap = (R * 2 - d) / 2
          const rel = (b.vx - a.vx) * ux + (b.vy - a.vy) * uy
          for (const [o, way] of [
            [a, -1],
            [b, 1],
          ] as const) {
            if (o.held) continue
            o.x += ux * lap * way
            o.y += uy * lap * way
            if (rel < 0) {
              o.vx -= ux * rel * 0.75 * way
              o.vy -= uy * rel * 0.75 * way
            }
            if (rel < -20) {
              o.rest = false
              o.calm = 0
            }
          }
        }
      }
    }
    for (let i = list.length - 1; i >= 0; i--) {
      const o = list[i]
      // leaning on another one counts as lying still, too
      o.calm = !o.rest && hypot(o.vx, o.vy) < 45 ? o.calm + dt : 0
      if (o.calm > 0.5) {
        o.rest = true
        o.vx = o.vy = o.calm = 0
      }
      if (o.y > h + R * 2) list.splice(i, 1)
      // whatever it lay on has moved away
      else if (o.rest && o.twig < 0 && !boxes.some((b) => o.x > b.l - R && o.x < b.r + R && abs(o.y + R - b.t) < 4) && !list.some((q) => q !== o && q.twig < 0 && q.y > o.y && hypot(q.x - o.x, q.y - o.y) < R * 2.2)) o.rest = false
    }

    /* the branch */
    const b = boxes[0]
    const jig = reduced ? 0 : shaking * sin(t * 40) * 2
    ctx.lineCap = 'round'
    const branch = (width: number, tint: string) => {
      ctx.beginPath()
      ctx.moveTo(b.l + 6, b.b + 2)
      for (let x = b.l + 6; x < b.r - 4; x += 14) ctx.lineTo(x, b.b + 5 + sin(((x - b.l) / (b.r - b.l)) * 9) * 3 + jig)
      ctx.lineWidth = width
      ctx.strokeStyle = tint
      ctx.stroke()
    }
    ctx.lineJoin = 'round'
    branch(6 * size, '#4a2f1b')
    branch(2 * size, '#93683f')
    for (let i = 0; i < n; i++) {
      const [x, y] = twig(i)
      ctx.beginPath()
      ctx.moveTo(x - 5, b.b + 5 + jig)
      ctx.quadraticCurveTo(x, b.b + 7, x, y - R * 1.3)
      ctx.lineWidth = 2
      ctx.strokeStyle = '#6b4729'
      ctx.stroke()
    }
    for (let i = 0; i < n * 2; i++) {
      const u = (i + 0.2) / (n * 2)
      leaf(ctx, b.l + (b.r - b.l) * u, b.b + 5 + jig, 0.35 * sin(i * 2.1) + (i % 2 ? 0.5 : -0.5) + jig * 0.06, (0.8 + 0.25 * sin(i * 4)) * size, paint[i % paint.length])
    }
    for (let i = leaves.length - 1; i >= 0; i--) {
      const l = leaves[i]
      l.t += dt
      l.y += (62 + 34 * sin(l.t * 3)) * dt
      l.x += cos(l.t * 3) * 46 * dt
      if (l.y > h || reduced) {
        leaves.splice(i, 1)
        continue
      }
      ctx.globalAlpha = clamp((h - l.y) / 30, 0, 1)
      leaf(ctx, l.x, l.y, sin(l.t * 3) * 0.9 + l.a, 0.85 * size, l.color)
      ctx.globalAlpha = 1
    }

    for (const o of list) {
      ctx.save()
      ctx.globalAlpha = clamp((h + R - o.y) / 30, 0, 1)
      ctx.translate(o.x, o.y)
      ctx.rotate(o.a)
      const z = (R / 9) * (0.15 + 0.85 * o.grow)
      ctx.scale(z, z)
      acorn(ctx, color, capColor)
      ctx.restore()
    }
    return !reduced && (busy || leaves.length > 0)
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)

  useEffect(() => {
    if (!enabled) return
    // a few come down on their own, so you see what they do
    const timers = [500, 900, 1500].map((ms, i) =>
      setTimeout(() => {
        const o = s.list.find((q) => q.twig === (i * 3 + 1) % n)
        if (o) loosen(o)
        wake()
      }, ms),
    )
    const press = (e: MouseEvent | TouchEvent) => {
      if ('button' in e && !isPrimaryPress(e)) return
      const p = 'touches' in e ? e.touches[0] : e
      const r = ref.current?.getBoundingClientRect()
      if (!r) return
      const x = p.clientX - r.left
      const y = p.clientY - r.top
      const o = reachable(x, y)
      if (o) {
        loosen(o)
        o.held = true
      } else if (onBranch(x, y)) s.shake = 1
      else return
      e.preventDefault()
      wake()
    }
    window.addEventListener('mousedown', press)
    window.addEventListener('touchstart', press, { passive: false })
    return () => {
      timers.forEach(clearTimeout)
      window.removeEventListener('mousedown', press)
      window.removeEventListener('touchstart', press)
      if (s.cursor) document.documentElement.style.cursor = s.cursor = ''
      s.list.length = s.leaves.length = s.started = 0
    }
  }, [enabled, size])

  return (
    <AnticHost canvasRef={ref} hostRef={host} bleed={[TOP, SIDE, BELOW, SIDE]} className={className} style={style}>
      {children}
    </AnticHost>
  )
}

/** Hanging way up: stalk and cap on top, point below. */
function acorn(ctx: CanvasRenderingContext2D, nut: string, cap: string) {
  const g = ctx.createLinearGradient(-8, -4, 8, 6)
  g.addColorStop(0, 'rgba(255,255,255,.5)')
  g.addColorStop(0.4, 'rgba(255,255,255,0)')
  g.addColorStop(1, 'rgba(50,15,0,.5)')
  const body = new Path2D('M-7.5-3C-8.5 5-3 9-1 10.5L0 13 1 10.5C3 9 8.5 5 7.5-3z')
  const hat = new Path2D('M-9.5-2C-10-10-3-11.5 0-11.5S10-10 9.5-2Q0 1-9.5-2z')
  for (const [p, tint] of [
    [body, nut],
    [hat, cap],
  ] as const) {
    ctx.fillStyle = tint
    ctx.fill(p)
    ctx.fillStyle = g
    ctx.fill(p)
  }
  ctx.strokeStyle = 'rgba(0,0,0,.35)'
  ctx.lineWidth = 0.9
  ctx.stroke(new Path2D('M-7-8L3-.8M-3-10.8L8-2.5M7-8L-3-.8M3-10.8L-8-2.5'))
  ctx.strokeStyle = cap
  ctx.lineWidth = 2.4
  ctx.stroke(new Path2D('M0-11Q0-14 2-15.5'))
}

/** An oak leaf hanging from x, y. */
function leaf(ctx: CanvasRenderingContext2D, x: number, y: number, a: number, k: number, color: string) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(a)
  ctx.scale(k, k)
  ctx.fillStyle = color
  ctx.fill(new Path2D('M0 0C3 3 7 2 7 6 7 8 4 9 5 11 9 11 10 16 7 18 5 19 5 21 5 23 4 27 1 28 0 30-1 28-4 27-5 23-5 21-5 19-7 18-10 16-9 11-5 11-4 9-7 8-7 6-7 2-3 3 0 0z'))
  ctx.strokeStyle = 'rgba(60,20,0,.4)'
  ctx.lineWidth = 1
  ctx.stroke(new Path2D('M0 0V26M0 9L5 6M0 9L-5 6M0 17L6 14M0 17L-6 14'))
  ctx.restore()
}
