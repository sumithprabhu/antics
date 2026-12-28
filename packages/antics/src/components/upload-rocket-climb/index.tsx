import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { TAU, clamp, pick, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'

export interface UploadRocketClimbProps extends AnticProps {
  /** Real progress, 0 to 1. At 1 `children` show instead. */
  value: number
  children?: ReactNode
  /** Height of the sky in px. Default 270. */
  height?: number
  /** Colour of the nose, fins and window ring. */
  color?: string
  flameColor?: string
  /** Colours of the sky from top to bottom. */
  skyColors?: readonly string[]
  starColor?: string
  /** Stars in the sky at once. Default 6. */
  stars?: number
  /** Default 4. */
  clouds?: number
  /** Accessible name of the progressbar. */
  label?: string
  className?: string
  style?: CSSProperties
}

interface Bit {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  life: number
  color: string
}
interface Thing {
  x: number
  y: number
  r: number
  /** Place in the line behind the rocket, or -1 while still in the sky. */
  line: number
}

const SKY = ['#0b1030', '#2b3a86', '#6f8fe0']
const { sin, cos, min, max, hypot, PI } = Math

interface LoaderProps {
  draw: (frame: Frame, out: number) => boolean
  /** A press at canvas x, y. Return true if it landed on the toy. */
  press: (x: number, y: number) => boolean
  /** Arrow keys give -1 or 1, Space and Enter 0. */
  poke: (dir: number) => void
  done: boolean
  /** Seconds the canvas plays on over the finished content. */
  tail: number
  play: boolean
  w: number | string
  h: number
  /** Canvas reach past the box: top, right, bottom, left. */
  bleed: [number, number, number, number]
  label: string
  value?: number
  className?: string
  style?: CSSProperties
  children?: ReactNode
}

/** The box and canvas of the loader. `children` replace it in the very render `done` is set; the ending plays over them. */
function Loader({ draw, press, poke, done, tail, play, w, h, bleed, label, value, className, style, children }: LoaderProps) {
  const [t, r, b, l] = bleed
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
    let mine = false
    const down = (e: PointerEvent) => {
      const box = ref.current!.getBoundingClientRect()
      mine = !e.button && latest.current(e.clientX - box.left, e.clientY - box.top)
      if (mine) wake()
    }
    // only a press on the toy itself keeps the page from scrolling
    const touch = (e: TouchEvent) => mine && e.preventDefault()
    el.addEventListener('pointerdown', down)
    el.addEventListener('touchstart', touch, { passive: false })
    return () => {
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('touchstart', touch)
    }
  }, [on])

  const wide = typeof w === 'string'
  const loading = !done && {
    role: 'progressbar',
    'aria-label': label,
    'aria-valuemin': 0,
    'aria-valuemax': 100,
    'aria-valuenow': value === undefined ? undefined : Math.round(value * 100),
    tabIndex: play ? 0 : undefined,
    onKeyDown: (e: KeyboardEvent) => {
      const dir = { ArrowLeft: -1, ArrowRight: 1, ' ': 0, Enter: 0 }[e.key]
      if (!on || dir === undefined) return
      e.preventDefault()
      poke(dir)
      wake()
    },
  }
  return (
    <div
      ref={host}
      data-antic=""
      className={className}
      {...loading}
      style={{
        position: 'relative',
        display: wide ? 'block' : 'inline-block',
        verticalAlign: 'middle',
        ...(!done && { width: w, height: h, userSelect: 'none', WebkitUserSelect: 'none' }),
        ...style,
      }}
    >
      {done && children}
      {live && (
        <canvas
          ref={ref}
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: `calc(50% - ${h / 2 + t}px)`,
            left: wide ? -l : `calc(50% - ${(w as number) / 2 + l}px)`,
            width: wide ? `calc(100% + ${l + r}px)` : (w as number) + l + r,
            height: h + t + b,
            pointerEvents: 'none',
            zIndex: 1,
          }}
        />
      )}
    </div>
  )
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, turn: number) {
  ctx.beginPath()
  for (let i = 0; i < 10; i++) {
    const a = turn - PI / 2 + (i * PI) / 5
    const d = i % 2 ? r * 0.5 : r
    ctx.lineTo(x + cos(a) * d, y + sin(a) * d)
  }
  ctx.closePath()
  ctx.lineJoin = 'round'
  ctx.lineWidth = r * 0.3
  ctx.stroke()
  ctx.fill()
}

/** Nose up, its middle at 0, 0, about 56 px tall. */
function rocket(ctx: CanvasRenderingContext2D, color: string, flame: string, heat: number, flick: number) {
  const f = 14 + heat * 26 + flick * 6
  for (const [k, c] of [[1, flame], [0.6, '#fff3c4']] as const) {
    ctx.fillStyle = c
    ctx.beginPath()
    ctx.moveTo(-7 * k, 22)
    ctx.quadraticCurveTo(-9 * k, 26 + f * 0.4 * k, 0, 22 + f * k)
    ctx.quadraticCurveTo(9 * k, 26 + f * 0.4 * k, 7 * k, 22)
    ctx.fill()
  }
  ctx.fillStyle = color
  for (const k of [-1, 1]) {
    ctx.beginPath()
    ctx.moveTo(k * 9, 4)
    ctx.quadraticCurveTo(k * 20, 12, k * 19, 26)
    ctx.quadraticCurveTo(k * 13, 19, k * 7, 20)
    ctx.fill()
  }
  const hull = () => {
    ctx.beginPath()
    ctx.moveTo(0, -31)
    ctx.bezierCurveTo(11, -20, 14, 2, 8, 21)
    ctx.lineTo(-8, 21)
    ctx.bezierCurveTo(-14, 2, -11, -20, 0, -31)
  }
  hull()
  ctx.fillStyle = '#f4f6fc'
  ctx.fill()
  ctx.save()
  hull()
  ctx.clip()
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.ellipse(0, -34, 16, 17, 0, 0, TAU)
  ctx.fill()
  ctx.fillRect(-14, 14, 28, 3)
  const g = ctx.createLinearGradient(-12, 0, 12, 0)
  g.addColorStop(0, 'rgba(255,255,255,.35)')
  g.addColorStop(0.4, 'rgba(255,255,255,0)')
  g.addColorStop(1, 'rgba(20,25,70,.42)')
  ctx.fillStyle = g
  ctx.fillRect(-16, -34, 32, 60)
  ctx.restore()
  ctx.beginPath()
  ctx.arc(0, -5, 6, 0, TAU)
  ctx.fillStyle = '#23356e'
  ctx.fill()
  ctx.strokeStyle = color
  ctx.lineWidth = 2.4
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(-1.8, -7, 1.7, 0, TAU)
  ctx.fillStyle = '#bfe0ff'
  ctx.fill()
  ctx.fillStyle = '#5a6076'
  ctx.fillRect(-7, 20, 14, 3)
}

/**
 * An upload shown as a rocket on its way to the moon. Its height is the real
 * percentage; sideways it is yours to fly, through clouds and past stars.
 */
export function UploadRocketClimb({
  value,
  children,
  height = 270,
  color = '#ff5a5f',
  flameColor = '#ffb52e',
  skyColors = SKY,
  starColor = '#ffe27a',
  stars = 6,
  clouds = 4,
  label = 'Uploading',
  className,
  style,
  ...schedule
}: UploadRocketClimbProps) {
  const enabled = useEnabled(schedule)
  const v = clamp(value || 0, 0, 1)
  const done = v >= 1
  const s = useRef({ x: -1, y: 0, vx: 0, vy: 0, tilt: 0, held: false, gx: 0, gy: 0, heat: 0, key: 0, stars: [] as Thing[], clouds: [] as Thing[], bits: [] as Bit[], got: 0, w: 1, trail: [] as number[] }).current

  const burst = (x: number, y: number, n: number, power: number, r: number, color: string, life = 0.8) => {
    while (n-- > 0 && s.bits.length < 90) {
      const a = rand(0, TAU)
      const p = power * rand(0.35, 1)
      s.bits.push({ x, y, vx: cos(a) * p, vy: sin(a) * p, r: r * rand(0.6, 1.3), life: life * rand(0.7, 1.2), color })
    }
  }

  const draw = ({ ctx, w, h, dt, t, pointer, reduced }: Frame, out: number) => {
    s.w = w
    if (w < 60) return false
    const goal = h - 46 - v * (h - 108) // the true height
    if (s.x < 0) {
      s.x = w * 0.5
      s.y = goal
    }
    s.x = clamp(s.x, 24, w - 24)
    const fill = (list: Thing[], n: number, lo: number, hi: number) => {
      list.length = min(list.length, n)
      while (list.length < n) list.push({ x: rand(20, w - 20), y: rand(40, h - 20), r: rand(lo, hi), line: -1 })
    }
    fill(s.stars, clamp(Math.round(stars), 0, 14), 7, 10)
    fill(s.clouds, clamp(Math.round(clouds), 0, 8), 17, 26)

    /* fly */
    const px = s.x
    const py = s.y
    if (s.held && !pointer.down) {
      s.held = false
      s.heat = 1
    }
    if (s.held) {
      s.x = clamp(pointer.x + s.gx, 20, w - 20)
      s.y = clamp(pointer.y + s.gy, 32, h - 30)
      s.vx = s.vy = 0
    } else if (reduced) s.y = goal
    else {
      const steer = enabled && pointer.inside && !done
      const to = steer ? clamp(pointer.x, 24, w - 24) : s.x + s.key * 60
      s.key *= 1 - min(1, dt * 3)
      s.vx += ((to - s.x) * 46 - s.vx * 9) * dt
      s.vy += ((goal - s.y) * 60 - s.vy * 9) * dt
      s.x = clamp(s.x + s.vx * dt, 20, w - 20)
      s.y = clamp(s.y + s.vy * dt, 30, h - 24)
    }
    const speed = dt ? hypot(s.x - px, s.y - py) / dt : 0
    s.heat = clamp(max(s.heat - dt * 1.3, speed / 900), 0, 1)
    s.tilt += (clamp(dt ? ((s.x - px) / dt) * 0.0022 : 0, -0.9, 0.9) - s.tilt) * min(1, dt * 10)
    if (reduced) s.tilt = 0
    if (!reduced) {
      s.trail.unshift(s.x, s.y + 24)
      s.trail.length = min(s.trail.length, 240)
      if (Math.random() < 0.3 + s.heat) {
        s.bits.push({ x: s.x - sin(s.tilt) * 34, y: s.y + 34, vx: rand(-14, 14), vy: rand(40, 90), r: rand(2, 4.5), life: 0.7, color: 'rgba(235,240,255,.5)' })
      }
    }

    /* what it meets on the way: test the whole step, not just where it ended up */
    const near = (o: Thing, reach: number) => {
      const dx = s.x - px
      const dy = s.y - py
      const k = clamp(((o.x - px) * dx + (o.y - py) * dy) / (dx * dx + dy * dy || 1), 0, 1)
      return hypot(o.x - px - dx * k, o.y - py - dy * k) < reach
    }
    for (const o of s.clouds) {
      if (!reduced) o.y += dt * (9 + o.r * 0.5)
      if (!done && near(o, o.r + 15)) {
        burst(o.x, o.y, 12, 120, 6, 'rgba(255,255,255,.75)', 0.7)
        o.y = h + 90
      }
      if (o.y > h + 60) {
        o.y = -rand(30, 160)
        o.x = rand(20, w - 20)
      }
    }
    for (const o of s.stars) {
      if (o.line < 0) {
        if (!reduced) o.y += dt * 24
        if (!done && near(o, 26)) {
          o.line = s.got++
          burst(o.x, o.y, 8, 130, 2.2, starColor, 0.6)
        } else if (o.y > h + 20) {
          o.y = -rand(10, 80)
          o.x = rand(20, w - 20)
        }
      } else {
        // fall in behind the rocket, one after the other
        const i = min(s.trail.length / 2 - 1, 5 + (s.got - 1 - o.line) * 5)
        const tx = i >= 0 ? s.trail[i * 2] : s.x
        const ty = (i >= 0 ? s.trail[i * 2 + 1] : s.y) + 14 + (s.got - 1 - o.line) * 11
        o.x += (tx - o.x) * min(1, dt * 9)
        o.y += (ty - o.y) * min(1, dt * 9)
        if (s.got - o.line > 8) {
          // the line is full: the last one sets off again
          burst(o.x, o.y, 6, 90, 2, starColor, 0.5)
          o.line = -1
          o.y = -rand(10, 60)
          o.x = rand(20, w - 20)
        }
      }
    }

    /* sky, moon, clouds */
    const fade = done ? clamp(1 - (out - 0.15) * 2.6, 0, 1) : 1
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(0, 0, w, h, 16)
    ctx.clip()
    ctx.globalAlpha = fade
    const sky = ctx.createLinearGradient(0, 0, 0, h)
    const list = skyColors.length ? skyColors : SKY
    list.forEach((c, i) => sky.addColorStop(list.length > 1 ? i / (list.length - 1) : 0, c))
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#fff'
    for (let i = 0; i < 40; i++) {
      const y = (i * 53.7) % (h * 0.75)
      ctx.globalAlpha = fade * (1 - y / (h * 0.75)) * (0.35 + 0.35 * sin(i * 2.1 + (reduced ? 0 : t * 1.5)))
      ctx.fillRect((i * 97.3) % w, y, 1.6, 1.6)
    }
    ctx.globalAlpha = fade
    const mr = min(w * 0.3, 90)
    const my = 22 - mr
    ctx.fillStyle = '#e9ebf4'
    ctx.beginPath()
    ctx.arc(w / 2, my, mr, 0, TAU)
    ctx.fill()
    ctx.fillStyle = 'rgba(120,130,165,.35)'
    for (const [dx, dy, r] of [[-0.42, 0.72, 0.13], [0.08, 0.86, 0.08], [0.46, 0.7, 0.11], [-0.12, 0.62, 0.07]]) {
      ctx.beginPath()
      ctx.ellipse(w / 2 + dx * mr, my + dy * mr, r * mr, r * mr * 0.7, 0, 0, TAU)
      ctx.fill()
    }
    /* the true height, marked on the side */
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 1.5
    ctx.globalAlpha = fade * 0.4
    ctx.beginPath()
    for (let i = 0; i <= 10; i++) {
      const y = h - 46 - (i / 10) * (h - 108)
      ctx.moveTo(0, y)
      ctx.lineTo(i % 5 ? 7 : 13, y)
    }
    ctx.stroke()
    if (!done) {
      ctx.globalAlpha = 1
      ctx.fillStyle = '#fff'
      ctx.beginPath()
      ctx.moveTo(10, goal)
      ctx.lineTo(18, goal - 5)
      ctx.lineTo(18, goal + 5)
      ctx.fill()
      ctx.font = '700 13px system-ui,sans-serif'
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'left'
      ctx.fillText(`${Math.round(v * 100)}%`, 23, goal + 0.5)
    }
    for (const o of s.clouds) {
      ctx.globalAlpha = fade * 0.85
      ctx.fillStyle = '#fff'
      ctx.beginPath()
      for (const [dx, dy, k] of [[-0.8, 0.15, 0.6], [0, -0.12, 0.85], [0.8, 0.18, 0.62], [0.35, 0.3, 0.6], [-0.35, 0.3, 0.6]]) {
        ctx.moveTo(o.x + (dx + k) * o.r, o.y + dy * o.r)
        ctx.arc(o.x + dx * o.r, o.y + dy * o.r, k * o.r, 0, TAU)
      }
      ctx.fill()
      ctx.globalAlpha = fade * 0.16
      ctx.fillStyle = '#4660b0'
      ctx.beginPath()
      ctx.ellipse(o.x, o.y + o.r * 0.6, o.r * 1.1, o.r * 0.3, 0, 0, TAU)
      ctx.fill()
    }
    ctx.restore()

    if (done && !reduced && out < 0.5 && Math.random() < 0.4) {
      burst(rand(w * 0.15, w * 0.85), rand(h * 0.15, h * 0.6), 16, 260, 3, pick([color, flameColor, starColor, '#8fd3ff']), 0.7)
    }
    s.bits = s.bits.filter((b) => {
      b.life -= dt
      if (b.life <= 0) return false
      b.vx *= 1 - dt * 2.4
      b.vy *= 1 - dt * 2.4
      b.x += b.vx * dt
      b.y += b.vy * dt
      ctx.globalAlpha = min(1, b.life * 2.2)
      ctx.fillStyle = b.color
      ctx.beginPath()
      ctx.arc(b.x, b.y, b.r * (0.5 + b.life), 0, TAU)
      ctx.fill()
      return true
    })
    if (done) s.got = 0
    ctx.fillStyle = ctx.strokeStyle = starColor
    for (const o of s.stars) {
      ctx.globalAlpha = fade
      star(ctx, o.x, o.y, o.r * (o.line < 0 ? 1 : 0.8), reduced ? 0 : t * (o.line < 0 ? 0.7 : 3) + o.r)
      if (done) o.line = -1
    }
    ctx.globalAlpha = done ? clamp(2 - out * 2.6, 0, 1) : 1
    ctx.save()
    ctx.translate(s.x, s.y - (done ? out * out * 60 : 0))
    ctx.rotate(s.tilt)
    rocket(ctx, color, flameColor, reduced ? 0.2 : s.heat, reduced ? 0 : sin(t * 47))
    ctx.restore()
    ctx.globalAlpha = 1
    return !reduced
  }

  const press = (x: number, y: number) => {
    if (hypot(x - s.x, (y - s.y) * 0.75) > 32) return false
    s.held = true
    s.gx = s.x - x
    s.gy = s.y - y
    return true
  }
  const poke = (dir: number) => {
    s.key = dir * 3
    if (!dir) s.vy -= 420
    s.heat = 1
  }

  return (
    <Loader
      draw={draw}
      press={press}
      poke={poke}
      done={done}
      tail={0.95}
      play={enabled}
      w="100%"
      h={height}
      bleed={[0, 0, 0, 0]}
      label={label}
      value={v}
      className={className}
      style={style}
    >
      {children}
    </Loader>
  )
}
