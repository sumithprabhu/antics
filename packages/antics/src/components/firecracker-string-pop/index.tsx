import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, TAU, clamp, lerp, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'

export interface FirecrackerStringPopProps extends AnticProps {
  /** The element the string hangs from. Scraps land on its top edge. */
  children: ReactNode
  /** Which side the string hangs on. Default `"right"`. */
  side?: 'left' | 'right'
  /** How many firecrackers. Default: enough to run the height of the element, 4 to 26. */
  count?: number
  /** Firecracker and paper colour. Default red. */
  color?: string
  /** Trim, spark and odd-scrap colour. Default gold. */
  accent?: string
  /** Change this value to light the fuse from code, for example after a win. */
  trigger?: unknown
  /** Called when the last firecracker has gone off. */
  onFinish?: () => void
  className?: string
  style?: CSSProperties
}

interface Scrap {
  x: number
  y: number
  vx: number
  vy: number
  rot: number
  vr: number
  /** Random phase; also decides flutter timing and resting depth. */
  ph: number
  gold: boolean
  /** Lying on the top edge. */
  rest: boolean
  /** May still land on the top edge (swept scraps fall past it). */
  land: boolean
}
interface Spark {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  /** 6 and up is a pop flash rather than a spark. */
  r: number
}

const TOP = 110 // canvas reach above the element
const SIDE = 90
const BOTTOM = 80
const GAP = 9 // cord length per firecracker
const MAX_SCRAPS = 150
const MAX_SPARKS = 60
// phases
const IDLE = 0
const FUSE = 1
const POP = 2
const SPENT = 3
const GROW = 4

/** Distance from point p to the stretch a-b the cursor covered since the last frame. */
function distSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax
  const dy = by - ay
  const k = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1)
  return Math.hypot(px - ax - dx * k, py - ay - dy * k)
}

/**
 * A string of firecrackers hangs down the side of whatever you wrap. Click it
 * to light the fuse: they pop one by one and litter the top edge with paper
 * scraps that the cursor can sweep off. A fresh string grows back.
 */
export function FirecrackerStringPop({
  children,
  side = 'right',
  count,
  color = '#d8232e',
  accent = '#f4c24f',
  trigger,
  onFinish,
  className,
  style,
  ...schedule
}: FirecrackerStringPopProps) {
  const enabled = useEnabled(schedule)
  const s = useRef({
    scraps: [] as Scrap[],
    sparks: [] as Spark[],
    ring: 0,
    phase: IDLE,
    tm: 0,
    popped: 0,
    grow: 1,
    /** Sway angle of the cord and its velocity. */
    a: 0,
    av: 0,
    /** Cord anchor and the lowest point that takes a click, for hit tests. */
    x0: -1e4,
    yb: 0,
    /** Cursor position last frame, so a fast sweep cannot jump over scraps. */
    qx: -1e4,
    qy: 0,
    pending: false,
    last: trigger,
  }).current

  const scrap = (p: Scrap) => {
    if (s.scraps.length < MAX_SCRAPS) s.scraps.push(p)
    else s.scraps[s.ring++ % MAX_SCRAPS] = p
  }
  const spark = (x: number, y: number, r: number, v: number) => {
    if (s.sparks.length < MAX_SPARKS) s.sparks.push({ x, y, vx: rand(-v, v), vy: rand(-v * 1.4, v * 0.2), life: 1, r })
  }

  const draw = ({ ctx, w, h, dt, t, pointer, reduced }: Frame) => {
    const bw = w - SIDE * 2
    const bh = h - TOP - BOTTOM
    if (bw <= 0) return
    const n = clamp(Math.round(count ?? (bh + 40) / GAP), 4, 26)
    const dir = side === 'right' ? 1 : -1
    const cx = dir > 0 ? SIDE + bw : SIDE // the corner it is tied to
    const x0 = cx + dir * 13
    const y0 = TOP + 6
    const yEnd = y0 + 10 + n * GAP
    const yTip = yEnd + 12
    /** Cord x at height y, with sway. */
    const X = (y: number) => x0 + s.a * (y - y0)
    ctx.clearRect(0, 0, w, h)

    const px = pointer.x
    const py = pointer.y
    const near = py > y0 - 4 && py < yTip + 12 ? Math.abs(px - X(py)) : 99
    s.x0 = x0
    s.yb = yTip + 12
    const qx = s.qx < -1e3 ? px : s.qx
    const qy = s.qx < -1e3 ? py : s.qy
    s.qx = px
    s.qy = py
    const fire = s.pending
    // lit while the last string is still going off or growing back: the wish is kept
    if (reduced || s.phase === IDLE) s.pending = false

    if (reduced) {
      // No motion: a press swaps between a whole string and a spent one with scraps.
      if (fire) {
        s.scraps.length = 0
        if (s.popped) s.popped = 0
        else {
          s.popped = n
          for (let i = 0; i < 26; i++) {
            const ph = rand(0, TAU)
            scrap({ x: rand(SIDE + 6, SIDE + bw - 6), y: TOP - 1.5 - (ph % 4), vx: 0, vy: 0, rot: rand(-0.5, 0.5), vr: 0, ph, gold: i % 6 === 0, rest: true, land: true })
          }
          onFinish?.()
        }
      }
      s.a = 0
    } else {
      if (fire && s.phase === IDLE) {
        s.phase = FUSE
        s.tm = 0
      }
      if (s.phase === FUSE) {
        if ((s.tm += dt * 2) >= 1) {
          s.phase = POP
          s.tm = 0
        }
      } else if (s.phase === POP) {
        s.tm -= dt
        while (s.tm <= 0 && s.popped < n) {
          const i = n - 1 - s.popped++
          const sg = i % 2 ? 1 : -1
          const y = y0 + 10 + i * GAP
          const x = X(y) + sg * 4.2
          if (s.sparks.length < MAX_SPARKS) s.sparks.push({ x, y: y + 6, vx: 0, vy: 0, life: 1, r: rand(6, 9) })
          for (let j = 0; j < 3; j++) spark(x, y + 6, rand(0.8, 1.6), 190)
          for (let j = 0; j < 5; j++) {
            scrap({
              x,
              y: y + 6,
              vx: rand(-250, 250) - dir * 110, // lean towards the element
              vy: rand(-520, -60),
              rot: rand(0, TAU),
              vr: rand(-12, 12),
              ph: rand(0, TAU),
              gold: Math.random() < 0.18,
              rest: false,
              land: true,
            })
          }
          s.av += rand(-0.5, 0.5)
          s.tm += rand(0.05, 0.11)
        }
        if (s.popped >= n) {
          s.popped = n
          s.phase = SPENT
          s.tm = 2.2
          onFinish?.()
        }
      } else if (s.phase === SPENT) {
        if ((s.tm -= fire ? dt * 6 : dt) <= 0) {
          s.phase = GROW
          s.popped = 0
          s.grow = 0
        }
      } else if (s.phase === GROW && (s.grow += dt * 2) >= 1) {
        s.grow = 1
        s.phase = IDLE
      }
      // the cord swings from pops and from the cursor brushing past
      if (near < 14) s.av += pointer.vx * 0.012 * dt
      s.av += (-s.a * 40 - s.av * 2.5) * dt
      s.a = clamp(s.a + s.av * dt, -0.35, 0.35)
    }

    /* cord, fuse and firecrackers */
    const alive = Math.max(0, n - s.popped)
    const whole = alive === n && s.phase === IDLE
    // a fresh string unrolls from the top
    const k = s.grow * s.grow * (3 - 2 * s.grow) * alive
    const yBurn = s.phase === FUSE ? lerp(yTip, yEnd, s.tm) : y0 + 10 + k * GAP
    ctx.strokeStyle = '#a58a5c'
    ctx.lineWidth = 1.3
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(cx - dir * 7, TOP - 1)
    ctx.quadraticCurveTo(x0, TOP - 7, x0, y0)
    ctx.lineTo(X(Math.min(yBurn, yEnd)), Math.min(yBurn, yEnd))
    if (whole) ctx.quadraticCurveTo(X(yEnd) - dir * 4, yEnd + 7, X(yTip) + dir * 3, yTip)
    else if (s.phase === FUSE) ctx.lineTo(X(yBurn), yBurn)
    ctx.stroke()

    for (let i = 0; i < alive; i++) {
      const y = y0 + 10 + i * GAP
      ctx.save()
      ctx.translate(X(y), y)
      ctx.rotate((i % 2 ? -0.6 : 0.6) - s.a)
      const size = clamp(k - i, 0, 1)
      ctx.scale(size, size)
      ctx.fillStyle = color
      ctx.fillRect(-3, 0, 6, 15)
      ctx.fillStyle = accent
      ctx.fillRect(-3, 1.5, 6, 2)
      ctx.fillRect(-3, 11.5, 6, 2)
      ctx.fillStyle = 'rgba(255,255,255,.22)'
      ctx.fillRect(-3, 0, 1.6, 15)
      ctx.restore()
    }

    ctx.fillStyle = accent
    if (whole) {
      // a gold bead on the fuse tip: the thing to click
      ctx.beginPath()
      ctx.arc(X(yTip) + dir * 3, yTip, 1.8, 0, TAU)
      ctx.fill()
    } else if (s.phase === FUSE || s.phase === POP) {
      // the burning point climbing the string
      const bx = X(yBurn)
      if (Math.random() < 0.5) spark(bx, yBurn, rand(0.6, 1.3), 70)
      ctx.globalAlpha = 0.35
      ctx.beginPath()
      ctx.arc(bx, yBurn, 6, 0, TAU)
      ctx.fill()
      ctx.globalAlpha = 1
      ctx.fillStyle = '#fff4c9'
      ctx.beginPath()
      ctx.arc(bx, yBurn, 2.2, 0, TAU)
      ctx.fill()
    }

    /* paper scraps: fly, flutter, land on the top edge, get swept off */
    const sweeping = Math.hypot(pointer.vx, pointer.vy) > 140
    let flying = 0
    for (let i = s.scraps.length - 1; i >= 0; i--) {
      const p = s.scraps[i]
      let flip = 1
      if (p.rest) {
        if (sweeping && !reduced && distSeg(p.x, p.y, qx, qy, px, py) < 16) {
          p.rest = p.land = false
          p.vx = pointer.vx * 0.45 + rand(-70, 70)
          p.vy = -rand(90, 230)
          p.vr = rand(-12, 12)
        }
      } else {
        flying++
        const before = p.y
        const drag = 1 - 2.2 * dt
        p.vy = (p.vy + 520 * dt) * drag
        p.vx *= drag
        p.x += (p.vx + Math.sin(t * 7 + p.ph) * 26) * dt
        p.y += p.vy * dt
        p.rot += p.vr * dt
        flip = Math.cos(t * 9 + p.ph)
        const top = TOP - 1.5 - (p.ph % 4)
        if (p.land && p.vy > 0 && before <= top && p.y > top && p.x > SIDE + 5 && p.x < SIDE + bw - 5) {
          p.rest = true
          p.y = top
          p.rot = (p.ph % 1) - 0.5
        } else if (p.y > h + 8) {
          s.scraps[i] = s.scraps[s.scraps.length - 1]
          s.scraps.pop()
          continue
        }
      }
      ctx.fillStyle = p.gold ? accent : color
      ctx.globalAlpha = 0.72 + (p.ph % 1) * 0.28
      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(p.rot)
      ctx.fillRect(-2.5, -1.6 * flip, 5, 3.2 * flip)
      ctx.restore()
    }

    /* sparks and pop flashes */
    for (let i = s.sparks.length - 1; i >= 0; i--) {
      const p = s.sparks[i]
      const flash = p.r >= 6
      p.life -= dt * (flash ? 9 : 2.8)
      if (p.life <= 0) {
        s.sparks[i] = s.sparks[s.sparks.length - 1]
        s.sparks.pop()
        continue
      }
      p.vy += 300 * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      ctx.globalAlpha = p.life
      ctx.fillStyle = flash ? '#fff4c9' : accent
      ctx.beginPath()
      ctx.arc(p.x, p.y, flash ? p.r * (2 - p.life) : p.r, 0, TAU)
      ctx.fill()
    }
    ctx.globalAlpha = 1

    return !reduced && (s.phase !== IDLE || flying > 0 || s.sparks.length > 0 || Math.abs(s.a) > 0.002 || Math.abs(s.av) > 0.02)
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)

  // Light the fuse when `trigger` changes (not on mount).
  useEffect(() => {
    if (s.last === trigger) return
    s.last = trigger
    s.pending = true
    wake()
  }, [trigger])

  // A click on the string lights it, even one shorter than a frame.
  useEffect(() => {
    if (!enabled) return
    const press = (e: MouseEvent) => {
      if (e.button) return
      const r = ref.current?.getBoundingClientRect()
      if (!r) return
      const y = e.clientY - r.top
      if (y > TOP + 2 && y < s.yb && Math.abs(e.clientX - r.left - s.x0 - s.a * (y - TOP - 6)) < 20) {
        s.pending = true
        wake()
      }
    }
    window.addEventListener('mousedown', press)
    return () => window.removeEventListener('mousedown', press)
  }, [enabled])

  return (
    <AnticHost canvasRef={ref} bleed={[TOP, SIDE, BOTTOM, SIDE]} className={className} style={style}>
      {children}
    </AnticHost>
  )
}
