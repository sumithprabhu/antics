import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, TAU, clamp, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'
import { isCovered, isPrimaryPress } from '../../core/press'

export interface MonarchFlutterLandingProps extends AnticProps {
  /** A form, a card, or any piece of page. */
  children: ReactNode
  /** How many butterflies. Default 9. */
  count?: number
  /** Butterfly size, 1 is normal. */
  size?: number
  /** Wing colour. */
  color?: string
  /** Colour of the veins and wing edges. */
  edgeColor?: string
  /** Colour of the dots along the edge. */
  dotColor?: string
  /** How fast they fly, 1 is normal. */
  speed?: number
  /** Called when the whole swarm is let go. */
  onRelease?: () => void
  className?: string
  style?: CSSProperties
}

interface Butterfly {
  x: number
  y: number
  vx: number
  vy: number
  a: number
  /** Wing beat. */
  beat: number
  /** Its own place along the edge it lands on, 0..1. */
  seat: number
  /** Sitting still. */
  down: boolean
  /** Seconds before it may land again. */
  shy: number
  size: number
}

const PAD = 100
const { sin, cos, min, max, hypot, abs, PI } = Math

/**
 * Monarch butterflies settle along the top of whatever has focus, slowly
 * working their wings. Come near and they lift off. Hold the press and the
 * whole swarm gathers round the cursor; let go and they burst away.
 */
export function MonarchFlutterLanding({
  children,
  count = 9,
  size = 1,
  color = '#ff8a1f',
  edgeColor = '#241a26',
  dotColor = '#ffffff',
  speed = 1,
  onRelease,
  className,
  style,
  ...schedule
}: MonarchFlutterLandingProps) {
  const enabled = useEnabled(schedule)
  const host = useRef<HTMLDivElement | null>(null)
  const onReleaseRef = useRef(onRelease)
  onReleaseRef.current = onRelease
  const s = useRef({
    list: [] as Butterfly[],
    /** What they are sitting on. */
    perch: null as Element | null,
    gather: 0,
    /** Seconds the wings keep working after the last landing. */
    lively: 6,
    pressed: false,
  }).current

  const draw = ({ ctx, w, h, dt, t, pointer, reduced }: Frame) => {
    const { list } = s
    const n = clamp(Math.round(count), 0, 40)
    list.length = min(list.length, n)
    if (!host.current) return false
    if (!s.perch?.isConnected) s.perch = host.current.querySelector('input,textarea,button') ?? host.current.firstElementChild
    const box = ctx.canvas.getBoundingClientRect()
    const r = s.perch!.getBoundingClientRect()
    const left = r.left - box.left
    const top = r.top - box.top
    /** Seats alternate along the top edge, with the overflow on the sides of the element. */
    const seat = (b: Butterfly) => [left + 12 + (r.width - 24) * b.seat, top + 2] as const
    while (list.length < n) {
      const i = list.length
      const landed = i < n * 0.6 || reduced
      const b: Butterfly = { x: rand(0, w), y: rand(-30, h * 0.5), vx: 0, vy: 0, a: rand(-0.5, 0.5), beat: rand(0, TAU), seat: (i * 0.618 + 0.08) % 1, down: landed, shy: rand(0, 1), size: rand(0.8, 1.15) }
      if (landed) [b.x, b.y] = seat(b)
      list.push(b)
    }

    const { x: px, y: py } = pointer
    const pull = s.pressed && pointer.down && pointer.inside && !reduced
    s.gather = pull ? min(1, s.gather + dt * 1.5) : 0
    const pace = hypot(pointer.vx, pointer.vy)
    let flying = 0

    ctx.clearRect(0, 0, w, h)
    for (let i = 0; i < list.length; i++) {
      const b = list[i]
      const [sx, sy] = seat(b)
      const dx = b.x - px
      const dy = b.y - py
      const d = hypot(dx, dy) + 1
      if (reduced) {
        b.down = true
        b.beat = i
      }
      if (b.down) {
        if (abs(sx - b.x) + abs(sy - b.y) > 30 && !reduced) b.down = false // its perch has moved
        b.x = b.down ? sx : b.x
        b.y = b.down ? sy : b.y
        b.beat += dt * (1.6 + (i % 3) * 0.3)
        // up they go: brushed past, or called by the hand
        if (!reduced && (pull || (pointer.inside && d < (pace > 60 ? 60 : 22) * size))) {
          b.down = false
          b.shy = rand(0.8, 1.8)
          b.vx = (dx / d) * 160 + rand(-60, 60)
          b.vy = -rand(120, 230)
        }
      }
      if (!b.down) {
        flying++
        b.shy -= dt
        const flap = 17 + (i % 4) * 2
        b.beat += dt * flap
        // butterflies tumble about: everything they aim for is only roughly right
        let tx = sx + sin(t * 1.9 + i * 2.1) * 26
        let ty = sy - 14 + cos(t * 2.3 + i * 1.7) * 20
        let push = 3.2
        if (pull) {
          // a ring that spins round the cursor
          const a = t * (2.4 + (i % 3) * 0.5) + (i * TAU) / list.length
          const ring = (30 + (i % 3) * 17) * size
          tx = px + cos(a) * ring
          ty = py + sin(a) * ring * 0.8
          push = 7 + 5 * s.gather
        } else if (b.shy > 0) {
          tx = b.x + cos(i * 2.4 + t * 1.3) * 120
          ty = b.y + sin(i * 1.3 + t * 1.7) * 90
          if (pointer.inside && d < 90) {
            tx += (dx / d) * 160
            ty += (dy / d) * 160
          }
        } else if (hypot(sx - b.x, sy - b.y) < 46) {
          tx = sx
          ty = sy
          push = 6
        }
        const go = push * speed
        b.vx += ((clamp(tx, 16, w - 16) - b.x) * go - b.vx * 3) * dt
        b.vy += ((clamp(ty, 16, h - 16) - b.y) * go - b.vy * 3) * dt
        const v = hypot(b.vx, b.vy)
        const cap = min(1, ((pull ? 520 : 330) * speed) / (v + 1))
        b.vx *= cap
        b.vy *= cap
        b.x += (b.vx + sin(b.beat * 0.31) * 40) * dt
        b.y += (b.vy + cos(b.beat) * -44) * dt
        b.a += (clamp(b.vx * 0.006, -1, 1) - b.a) * min(1, dt * 6)
        if (!pull && b.shy <= 0 && hypot(sx - b.x, sy - b.y) < 7) {
          b.down = true
          b.a = rand(-0.45, 0.45)
          s.lively = 6
        }
      }
      ctx.save()
      ctx.translate(b.x, b.y)
      ctx.rotate(b.a)
      const z = size * b.size * 1.05
      ctx.scale(z, z)
      // sitting: a slow open and close, ending open; flying: full beats
      const wave = b.down ? 0.66 + 0.34 * cos(b.beat) * min(1, s.lively / 2) : 0.2 + 0.8 * abs(cos(b.beat * 0.5))
      if (b.down) ctx.translate(0, -15)
      monarch(ctx, reduced ? 0.7 + (i % 3) * 0.12 : wave, color, edgeColor, dotColor)
      ctx.restore()
    }
    s.lively = flying ? max(s.lively, 3) : max(0, s.lively - dt)
    return !reduced && (flying > 0 || s.lively > 0)
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)

  useEffect(() => {
    const el = host.current
    if (!el || !enabled) return
    const focus = (e: FocusEvent) => {
      s.perch = e.target as Element
      for (const b of s.list) b.shy = rand(0, 0.5)
      wake()
    }
    const press = (e: PointerEvent) => {
      if (isCovered(e, ref.current)) return
      if (!isPrimaryPress(e)) return
      const r = ref.current?.getBoundingClientRect()
      if (!r) return
      // a press on a real control is not for them
      if ((e.target as Element).closest('a,button,input,textarea,select,label')) return
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return
      s.pressed = true
      wake()
    }
    const free = () => {
      if (!s.pressed) return
      s.pressed = false
      // off in every direction
      s.list.forEach((b, i) => {
        const a = (i / s.list.length) * TAU + rand(-0.3, 0.3)
        if (b.down) return
        b.vx = cos(a) * 420
        b.vy = sin(a) * 420 - 60
        b.shy = rand(0.9, 2.2)
      })
      onReleaseRef.current?.()
      wake()
    }
    const still = (e: Event) => s.pressed && e.preventDefault()
    el.addEventListener('focusin', focus)
    window.addEventListener('pointerdown', press)
    window.addEventListener('pointerup', free)
    window.addEventListener('pointercancel', free)
    window.addEventListener('selectstart', still)
    return () => {
      el.removeEventListener('focusin', focus)
      window.removeEventListener('pointerdown', press)
      window.removeEventListener('pointerup', free)
      window.removeEventListener('pointercancel', free)
      window.removeEventListener('selectstart', still)
      s.pressed = false
      s.perch = null
      s.list.length = 0
    }
  }, [enabled])

  return (
    <AnticHost canvasRef={ref} hostRef={host} bleed={PAD} className={className} style={style}>
      {children}
    </AnticHost>
  )
}

const FORE = 'M1-4C5-17 17-25 26-23 29-19 25-8 18-3 12 1 5 1 1 0z'
const HIND = 'M1 0C8-1 18 0 20 6 20 13 13 18 8 16 4 14 1 7 1 2z'
/** Orange cells between the veins. */
const CELLS = 'M3-5C7-14 12-18 16-19L10-6zM18-20C21-21 23-21 24-20 24-15 21-10 18-8L12-6zM4-3L15-5C12-2 7-1 4-1.500zM3 1.500C8 1 13 1.5 16 4L6 6zM6 7.500L17 6C17 10 14 13 11 14zM3 4L5 8 9 14C6 13 3.5 9 3 4z'

/** Seen from above, head up; `open` is 1 with the wings flat. */
function monarch(ctx: CanvasRenderingContext2D, open: number, color: string, edge: string, dots: string) {
  for (const side of [-1, 1]) {
    ctx.save()
    ctx.scale(side * open, 1)
    for (const wing of [HIND, FORE]) {
      const p = new Path2D(wing)
      ctx.fillStyle = edge
      ctx.fill(p)
      ctx.strokeStyle = 'rgba(255,225,190,.35)'
      ctx.lineWidth = 0.7
      ctx.stroke(p)
    }
    const cells = new Path2D(CELLS)
    ctx.fillStyle = color
    ctx.fill(cells)
    const g = ctx.createLinearGradient(0, 0, 26, -10)
    g.addColorStop(0, 'rgba(120,20,0,.35)')
    g.addColorStop(0.6, 'rgba(255,230,120,.3)')
    ctx.fillStyle = g
    ctx.fill(cells)
    ctx.fillStyle = dots
    for (const [x, y] of [
      [25.4, -20.5],
      [25.4, -16.5],
      [23.5, -11.5],
      [20.6, -6.8],
      [18.7, 8],
      [16.4, 12.3],
      [12.6, 15.4],
    ]) {
      ctx.beginPath()
      ctx.arc(x, y, 0.95, 0, TAU)
      ctx.fill()
    }
    ctx.restore()
  }
  ctx.strokeStyle = edge
  ctx.lineCap = 'round'
  ctx.lineWidth = 1
  ctx.stroke(new Path2D('M0-7Q-2-13-6-15M0-7Q2-13 6-15'))
  ctx.beginPath()
  ctx.ellipse(0, 1, 1.9, 9, 0, 0, TAU)
  ctx.fillStyle = edge
  ctx.fill()
  ctx.strokeStyle = 'rgba(255,240,220,.4)'
  ctx.lineWidth = 0.6
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(0, -8, 2.2, 0, PI * 2)
  ctx.fill()
}
