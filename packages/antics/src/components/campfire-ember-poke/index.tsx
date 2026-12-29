import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, TAU, clamp, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'

export interface CampfireEmberPokeProps extends AnticProps {
  /** What sits above the fire, for example an empty state. Embers bump along under it. */
  children?: ReactNode
  /** Width of the fire in px. Default 110. */
  size?: number
  /** Flame colours, outside to inside. */
  colors?: string[]
  /** Colour of the logs. */
  logColor?: string
  /** How many embers fly, 1 is normal. */
  embers?: number
  /** Spare logs lying beside the fire. Default 3. */
  logs?: number
  /** Seconds the fire burns before it sinks to a glow if nobody touches it. Default 25. */
  burnTime?: number
  /** Called when a log lands on the fire. */
  onLog?: () => void
  className?: string
  style?: CSSProperties
}

interface Ember {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  life: number
  full: number
  /** Sparks fall back; embers float up. */
  spark: boolean
}
interface Log {
  x: number
  y: number
  vx: number
  vy: number
  a: number
  va: number
  held: boolean
  /** Lying in its place by the fire. */
  home: number
  /** Growing back, 0..1. */
  grow: number
}

const SIDE = 20
const FOOT = 16
const MAX_EMBERS = 260
/** The same colour, see-through. Plain `transparent` would fade through grey. */
const clear = (c: string) => (/^#[\da-f]{6}$/i.test(c) ? c + '00' : 'transparent')
const { sin, cos, min, max, hypot, abs } = Math

/**
 * A campfire burns under your empty state. Poke it with the cursor for a
 * shower of sparks, blow it about, or throw on one of the spare logs and
 * watch it roar. Embers float up and slide along the undersides above.
 */
export function CampfireEmberPoke({
  children,
  size = 110,
  colors = ['#ff4a1c', '#ff9a1f', '#ffe27a'],
  logColor = '#7a4a2a',
  embers = 1,
  logs = 3,
  burnTime = 25,
  onLog,
  className,
  style,
  ...schedule
}: CampfireEmberPokeProps) {
  const enabled = useEnabled(schedule)
  const host = useRef<HTMLDivElement | null>(null)
  const s = useRef({
    list: [] as Ember[],
    logs: [] as Log[],
    /** Size of the fire: about 0.2 glowing, 1 burning, 2 roaring. */
    heat: 1,
    left: burnTime,
    lean: 0,
    leanV: 0,
    owe: 0,
    qx: -1e4,
    qy: 0,
    fx: 0,
    fy: 0,
    cursor: '',
  }).current
  const high = size * 1.75 // room the fire needs under the children
  const paint = colors.length ? colors : ['#ff9a1f']

  const throwUp = (n: number, power: number) => {
    for (let i = 0; i < n * embers && s.list.length < MAX_EMBERS; i++) {
      const life = rand(0.5, 1.5)
      s.list.push({ x: s.fx + rand(-0.3, 0.3) * size, y: s.fy - rand(5, 0.35 * size), vx: rand(-1, 1) * power * 0.55, vy: -rand(0.35, 1.15) * power, r: rand(1, 2.7), life, full: life, spark: true })
    }
  }
  const place = (i: number, w: number) => [clamp(w / 2 + (i % 2 ? -1 : 1) * size * (0.98 + ((i / 2) | 0) * 0.32), size * 0.3, w - size * 0.3), s.fy - size * (0.05 + ((i / 2) | 0) * 0.02)] as const
  const grabbed = (x: number, y: number) => s.logs.find((o) => o.grow > 0.6 && hypot(x - o.x, (y - o.y) * 1.3) < size * 0.27)

  const draw = ({ ctx, canvas, w, h, dt, t, pointer, reduced }: Frame) => {
    const fx = (s.fx = w / 2)
    const fy = (s.fy = h - FOOT)
    const { list } = s
    ctx.clearRect(0, 0, w, h)
    ctx.lineCap = ctx.lineJoin = 'round'

    /* spare logs: drag or throw one onto the fire */
    const want = clamp(Math.round(logs), 0, 6)
    s.logs.length = min(s.logs.length, want)
    while (s.logs.length < want) s.logs.push({ x: 0, y: 0, vx: 0, vy: 0, a: 0, va: 0, held: false, home: 1, grow: 1 })
    const { x: px, y: py } = pointer
    const held = s.logs.find((o) => o.held)
    const near = pointer.inside && hypot(px - fx, (py - fy + size * 0.4) * 0.8) < size * 0.55
    const cur = held ? 'grabbing' : pointer.inside && grabbed(px, py) ? 'grab' : near ? 'pointer' : ''
    if (cur !== s.cursor) document.documentElement.style.cursor = s.cursor = cur
    let moving = false
    s.logs.forEach((o, i) => {
      const [hx, hy] = place(i, w)
      if (o.held) {
        o.x += (px - o.x) * min(1, dt * 32 + (reduced ? 1 : 0))
        o.y += (min(py, fy) - o.y) * min(1, dt * 32 + (reduced ? 1 : 0))
        o.a += (clamp(pointer.vx * 0.0008, -0.7, 0.7) - o.a) * min(1, dt * 9)
        if (!pointer.down) {
          o.held = false
          o.home = 0
          o.vx = clamp(pointer.vx, -900, 900)
          o.vy = clamp(pointer.vy, -900, 700)
          o.va = o.vx * 0.006
        }
      } else if (o.home) {
        o.x = hx
        o.y = hy
        o.a = 0.12 * (i % 2 ? -1 : 1)
        if (o.grow < 1) {
          o.grow = min(1, o.grow + dt / 0.7)
          moving = true
        }
        return
      } else {
        o.vy += 1300 * dt
        o.x += o.vx * dt
        o.y += o.vy * dt
        o.a += o.va * dt
        const onFire = abs(o.x - fx) < size * 0.5 && o.y > fy - size * 0.42
        if (onFire || (reduced && abs(o.x - fx) < size * 0.6)) {
          s.heat = min(2.3, s.heat + 0.9)
          s.left = burnTime
          throwUp(80, 430)
          onLog?.()
        }
        if (onFire || o.y > fy || reduced || o.x < -40 || o.x > w + 40) {
          // burnt, or back to the pile
          o.home = 1
          o.grow = 0
          if (!onFire) o.grow = 0.3
        }
      }
      moving = true
    })

    /* the cursor: a slow pass blows on it, a quick one pokes it */
    const dx = px - s.qx
    const pace = s.qx < -1e3 ? 0 : hypot(dx, py - s.qy) / (dt || 0.016)
    if (near && !held && !reduced) {
      s.leanV += clamp(pointer.vx, -900, 900) * dt * 0.02
      if (pace > 130) {
        s.left = burnTime
        s.heat = min(1.7, s.heat + dt * 1.6)
        throwUp(min(9, pace * dt * 0.45), 230 + min(260, pace * 0.25))
      }
    }
    s.qx = pointer.inside ? px : -1e4
    s.qy = py
    s.leanV += (-s.lean * 60 - s.leanV * 5) * dt
    s.lean += s.leanV * dt
    s.left = max(0, s.left - dt)
    const aim = s.left ? 1 : 0.22
    s.heat += (aim - s.heat) * min(1, dt * (s.heat > 1 ? 0.35 : 0.9))
    if (reduced) s.heat = 1
    const { heat } = s
    const T = reduced ? 2 : t

    /* warm light on the ground */
    const glow = ctx.createRadialGradient(fx, fy - size * 0.2, 4, fx, fy - size * 0.2, size * (0.9 + heat * 0.35))
    glow.addColorStop(0, paint[1 % paint.length])
    glow.addColorStop(1, clear(paint[1 % paint.length]))
    ctx.globalAlpha = min(0.45, 0.16 + heat * 0.13) + 0.02 * sin(T * 17)
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)
    ctx.globalAlpha = 1

    s.logs.forEach((o) => {
      ctx.save()
      ctx.translate(o.x, o.y)
      ctx.rotate(o.a)
      ctx.globalAlpha = o.grow
      timber(ctx, size * 0.5, size * 0.13, logColor)
      ctx.restore()
    })
    /* the hearth: back log, then flames, then two crossed in front */
    const beam = (x: number, y: number, a: number, len: number) => {
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(a)
      timber(ctx, len, size * 0.15, logColor)
      ctx.restore()
    }
    beam(fx, fy - size * 0.13, 0.05, size * 0.8)

    ctx.globalCompositeOperation = 'lighter'
    paint.forEach((tint, layer) => {
      const k = 1 - layer / (paint.length + 0.6)
      ctx.fillStyle = tint
      ctx.globalAlpha = 0.72
      for (let j = 0; j < 5; j++) {
        const at = (j - 2) / 2
        const wave = sin(T * (7 + j) + j * 2.1 + layer) * 0.16 + sin(T * 13.7 + j * 4.3) * 0.08
        const tall = size * (0.98 - abs(at) * 0.42) * (0.82 + wave) * k * (0.28 + 0.72 * heat)
        const half = size * 0.17 * (0.55 + 0.45 * k) * min(1.2, 0.6 + heat * 0.4)
        const x = fx + at * size * 0.3 * (0.6 + 0.4 * k)
        const y = fy - size * 0.1
        const tip = x + sin(T * 5 + j * 1.7) * size * 0.05 - at * size * 0.1 + s.lean * tall * 0.5
        ctx.beginPath()
        ctx.moveTo(x - half, y)
        ctx.bezierCurveTo(x - half * 1.5, y - tall * 0.42, tip - half * 0.1, y - tall * 0.55, tip, y - tall)
        ctx.bezierCurveTo(tip + half * 0.35, y - tall * 0.6, x + half * 1.5, y - tall * 0.42, x + half, y)
        ctx.quadraticCurveTo(x, y + half * 0.8, x - half, y)
        ctx.fill()
      }
    })
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'

    beam(fx - size * 0.16, fy - size * 0.07, -0.34, size * 0.72)
    beam(fx + size * 0.17, fy - size * 0.07, 0.36, size * 0.72)
    /* red-hot cracks in the front logs */
    ctx.strokeStyle = paint[0]
    ctx.lineWidth = size * 0.022
    ctx.globalAlpha = clamp(0.45 + heat * 0.3 + 0.2 * sin(T * 4), 0, 1)
    ctx.beginPath()
    for (let i = 0; i < 6; i++) {
      const d = i % 2 ? 1 : -1
      const x = fx + d * size * (0.04 + i * 0.045)
      const y = fy - size * (0.13 - i * 0.012)
      ctx.moveTo(x, y)
      ctx.lineTo(x + d * size * 0.06, y + size * 0.05)
    }
    ctx.stroke()
    ctx.globalAlpha = 1

    /* embers and sparks */
    if (!reduced) {
      for (s.owe += dt * 9 * heat * embers * (s.left ? 1 : 0); s.owe >= 1; s.owe--) {
        if (list.length >= MAX_EMBERS) continue
        const life = rand(2, 4.5)
        list.push({ x: fx + rand(-0.28, 0.28) * size, y: fy - size * rand(0.2, 0.7), vx: rand(-16, 16), vy: -rand(45, 95), r: rand(0.9, 2.3), life, full: life, spark: false })
      }
    }
    const box = list.length ? canvas.getBoundingClientRect() : null
    const roofs = box && host.current ? [...host.current.querySelectorAll(':scope > :not(canvas) :is(button,input,h1,h2,h3,h4,p,img,div), :scope > :not(canvas)')].slice(0, 12).map((e) => e.getBoundingClientRect()) : []
    ctx.globalCompositeOperation = 'lighter'
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i]
      p.life -= dt
      if (p.life <= 0 || reduced) {
        list[i] = list[list.length - 1]
        list.pop()
        continue
      }
      const oy = p.y
      if (p.spark) {
        p.vy += 330 * dt
        p.vx *= 1 - 0.8 * dt
      } else {
        p.vy += (-78 - p.vy) * min(1, dt * 2)
        p.vx += (sin(t * 2.2 + p.full * 40) * 90 + s.lean * 260 - p.vx * 1.2) * dt
      }
      p.x += p.vx * dt
      p.y += p.vy * dt
      for (const f of roofs) {
        const y = f.bottom - box!.top + 2
        if (oy >= y && p.y < y && p.x > f.left - box!.left && p.x < f.right - box!.left) {
          // under something: slide along it until there is a way round
          p.y = y
          p.vy = p.spark ? abs(p.vy) * 0.3 : 0
          p.vx += (p.x > (f.left + f.right) / 2 - box!.left ? 1 : -1) * 5
        }
      }
      if (p.spark && p.y > fy && p.vy > 0) {
        p.y = fy
        p.vy *= -0.4
      }
      const k = p.life / p.full
      const edge = clamp(min(p.x, w - p.x, p.y) / 14, 0, 1)
      ctx.strokeStyle = k > 0.6 ? (paint[2] ?? paint[0]) : k > 0.3 ? (paint[1] ?? paint[0]) : paint[0]
      ctx.beginPath()
      ctx.moveTo(p.x, p.y)
      ctx.lineTo(p.x - p.vx * (p.spark ? 0.03 : 0.01), p.y - p.vy * (p.spark ? 0.03 : 0.01) + 0.01)
      ctx.globalAlpha = min(1, k * 1.6) * 0.25 * edge
      ctx.lineWidth = p.r * 4.5
      ctx.stroke()
      ctx.globalAlpha = min(1, k * 2) * edge
      ctx.lineWidth = p.r * 1.4
      ctx.stroke()
    }
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = 1
    // it burns while there is fuel, then sinks to a glow and stops
    return !reduced && (s.left > 0 || moving || list.length > 0 || abs(heat - aim) > 0.02 || abs(s.lean) + abs(s.leanV) > 0.01)
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)

  useEffect(() => {
    if (!enabled) return
    s.left = burnTime
    const press = (e: MouseEvent | TouchEvent) => {
      if ('button' in e && e.button) return
      const p = 'touches' in e ? e.touches[0] : e
      const r = ref.current?.getBoundingClientRect()
      if (!r) return
      const x = p.clientX - r.left
      const y = p.clientY - r.top
      const o = grabbed(x, y)
      if (o) o.held = true
      else if (hypot(x - s.fx, (y - s.fy + size * 0.4) * 0.8) < size * 0.55) {
        s.left = burnTime
        s.heat = min(1.9, s.heat + 0.35)
        throwUp(46, 390)
      } else return
      e.preventDefault()
      wake()
    }
    window.addEventListener('mousedown', press)
    window.addEventListener('touchstart', press, { passive: false })
    return () => {
      window.removeEventListener('mousedown', press)
      window.removeEventListener('touchstart', press)
      if (s.cursor) document.documentElement.style.cursor = s.cursor = ''
      s.list.length = s.logs.length = 0
    }
  }, [enabled, size, burnTime, embers])

  return (
    <AnticHost canvasRef={ref} hostRef={host} bleed={[20, SIDE, FOOT, SIDE]} className={className} style={{ paddingBottom: enabled ? high : undefined, ...style }}>
      {children}
    </AnticHost>
  )
}

/** A log lying across 0,0, with bark lines and a cut end showing its rings. */
function timber(ctx: CanvasRenderingContext2D, len: number, thick: number, color: string) {
  const g = ctx.createLinearGradient(0, -thick / 2, 0, thick / 2)
  g.addColorStop(0, 'rgba(255,220,170,.35)')
  g.addColorStop(0.4, 'rgba(0,0,0,0)')
  g.addColorStop(1, 'rgba(0,0,0,.55)')
  ctx.beginPath()
  ctx.roundRect(-len / 2, -thick / 2, len, thick, thick * 0.45)
  for (const f of [color, g]) {
    ctx.fillStyle = f
    ctx.fill()
  }
  ctx.strokeStyle = 'rgba(30,12,4,.5)'
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let i = 0; i < 5; i++) {
    const x = -len * 0.4 + i * len * 0.17
    const y = thick * (0.24 * cos(i * 2.6))
    ctx.moveTo(x, y)
    ctx.lineTo(x + len * 0.1, y)
  }
  ctx.stroke()
  for (const [k, tint] of [
    [1, '#e2b784'],
    [0.62, '#c08a55'],
    [0.28, '#e2b784'],
  ] as const) {
    ctx.beginPath()
    ctx.ellipse(len / 2 - thick * 0.22, 0, thick * 0.32 * k, thick * 0.5 * k, 0, 0, TAU)
    ctx.fillStyle = tint
    ctx.fill()
  }
}
