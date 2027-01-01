import { useEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { AnticHost, clamp, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'
import { isCovered } from '../../core/press'

export interface MeteorShowerStreaksProps extends AnticProps {
  /** The card under the night sky. */
  children?: ReactNode
  /** Meteors per minute that fall by themselves. Default 14. */
  rate?: number
  /** Radius of a meteor in px. Default 13. */
  size?: number
  /** Direction they come from: -1 the left, 1 the right. Default 0.6. */
  slant?: number
  /** Background stars. Default 60. */
  stars?: number
  /** Tail colours, used in turn. */
  tailColors?: string[]
  /** Colour of the cooled rock. Default `"#6b5a68"`. */
  rock?: string
  /** Called when a meteor is called down or thrown, with the total so far. */
  onWish?: (total: number) => void
  className?: string
  style?: CSSProperties
}

interface Rock {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  /** 1 is white hot, 0 is cold. Above BURN it is still a meteor with a tail. */
  heat: number
  age: number
  a: number
  va: number
  tint: number
  tail: number[]
}
interface Spark {
  x: number
  y: number
  vx: number
  vy: number
  age: number
  tint: number
}

const { min, max, abs, hypot, sin, cos, atan2, exp, PI } = Math
const TOP = 230
const SIDE = 70
const BELOW = 60
const TAILS = ['#7fd4ff', '#ffb35c', '#c79bff', '#7dffc9']
const LIFE = 16

/**
 * A night sky over your card. Click it and a meteor comes down on that very
 * spot; drag and let go to throw one yourself. They crash on the top edge in a
 * shower of sparks and leave glowing rocks that bounce, roll and cool, and that
 * you can pick up and throw back into the sky.
 */
export function MeteorShowerStreaks({
  children,
  rate = 14,
  size = 13,
  slant = 0.6,
  stars = 60,
  tailColors = TAILS,
  rock = '#6b5a68',
  onWish,
  className,
  style,
  ...schedule
}: MeteorShowerStreaksProps) {
  const enabled = useEnabled(schedule)
  const s = useRef({
    rocks: [] as Rock[],
    sparks: [] as Spark[],
    /** Flashes on the ledge: x, seconds since. */
    hits: [] as { x: number; age: number; tint: number }[],
    held: null as Rock | null,
    /** A press on empty sky, waiting to become a click or a throw. */
    aim: null as { x: number; y: number } | null,
    was: false,
    next: 1.2,
    n: 0,
    wishes: 0,
    w: 0,
    h: 0,
  }).current

  const tint = (i: number) => tailColors[i % (tailColors.length || 1)] ?? TAILS[0]
  const make = (x: number, y: number, vx: number, vy: number, heat = 1): Rock => ({ x, y, vx, vy, r: size * rand(0.75, 1.15), heat, age: 0, a: rand(0, 6), va: rand(-5, 5), tint: s.n++, tail: [] })
  const add = (r: Rock) => {
    s.rocks.push(r)
    if (s.rocks.length > 14) s.rocks.splice(s.rocks.findIndex((o) => o !== s.held), 1)
    return r
  }
  /** Send one down so that it lands at (x, y). */
  const call = (x: number, y: number) => {
    const from = x + (y + 60) * slant * 1.1
    const time = 0.42
    add(make(from, -40, (x - from) / time, (y + 40) / time))
  }
  const find = (x: number, y: number) => s.rocks.find((r) => hypot(x - r.x, y - r.y) < r.r + 12)
  const sky = (x: number, y: number) => x > 0 && x < s.w && y > 0 && y < TOP - 2
  const burst = (x: number, y: number, k: number, power: number, t: number) => {
    while (k-- > 0 && s.sparks.length < 180) {
      const a = rand(-PI, 0)
      const v = rand(0.2, 1) * power
      s.sparks.push({ x, y, vx: cos(a) * v, vy: sin(a) * v, age: 0, tint: t })
    }
  }

  const draw = ({ ctx, w, h, dt, t, pointer: p, reduced }: Frame) => {
    const right = w - SIDE
    if (right <= SIDE) return false
    if (!s.w) for (const [u, r] of [[0.24, 0.95], [0.3, 0.6]]) s.rocks.push({ ...make(SIDE + (right - SIDE) * u, TOP - size, 0, 0, 0.42), r: size * r, va: 0 })
    s.w = w
    s.h = h

    if (p.down && !s.was) {
      s.held = find(p.x, p.y) ?? null
      if (!s.held && sky(p.x, p.y)) s.aim = { x: p.x, y: p.y }
    }
    if (!p.down) {
      if (s.held) {
        const r = s.held
        r.vx = clamp(p.vx, -1500, 1500)
        r.vy = clamp(p.vy, -1500, 1300)
        if (hypot(r.vx, r.vy) > 650) r.heat = 1 // thrown hard enough to burn again
        s.held = null
      }
      if (s.aim) {
        const dx = p.x - s.aim.x
        const dy = p.y - s.aim.y
        const d = hypot(dx, dy)
        if (reduced) add({ ...make(clamp(p.x, SIDE + 12, right - 12), TOP - size, 0, 0, 0.5), va: 0 })
        else if (d < 24) call(p.x, clamp(p.x, SIDE, right) === p.x ? TOP - size : h)
        else {
          const v = clamp(d * 4 + hypot(p.vx, p.vy) * 0.4, 600, 1300)
          add(make(p.x, p.y, (dx / d) * v, (dy / d) * v))
        }
        onWish?.(++s.wishes)
        s.aim = null
      }
    }
    s.was = p.down

    if (!reduced && rate > 0 && (s.next -= dt) < 0) {
      s.next = (60 / rate) * rand(0.5, 1.5)
      call(rand(-10, w * 1.05), rand() < 0.45 ? TOP - size : h + 120)
    }

    /* flight, crash, bounce, roll */
    const ledge = (x: number) => x > SIDE && x < right
    if (reduced) {
      for (const r of s.rocks) {
        if (r === s.held) [r.x, r.y] = [p.x, p.y]
        else [r.x, r.y] = [clamp(r.x, SIDE + 12, right - 12), TOP - r.r]
      }
    } else {
      s.rocks = s.rocks.filter((r) => {
        r.age += dt
        const fast = hypot(r.vx, r.vy)
        const burning = r.heat > 0.86 && fast > 260
        if (r.tail.length > 34 || (!burning && r.tail.length)) r.tail.splice(0, burning ? 2 : 4)
        if (r === s.held) {
          const k = min(1, dt * 30)
          r.x += (p.x - r.x) * k
          r.y += (min(p.y, ledge(r.x) ? TOP - r.r : h) - r.y) * k
          r.va = p.vx * 0.012
          r.a += r.va * dt
          r.age = min(r.age, LIFE - 5)
          r.heat = max(0.3, r.heat - dt * 0.3)
          return true
        }
        const steps = max(1, Math.ceil((fast * dt) / 8))
        const q = dt / steps
        for (let i = 0; i < steps; i++) {
          r.vy += (burning ? 240 : 1500) * q
          const y0 = r.y
          r.x += r.vx * q
          r.y += r.vy * q
          if (ledge(r.x) && y0 + r.r <= TOP + 9 && r.y + r.r > TOP) {
            r.y = TOP - r.r
            if (r.vy > 420) {
              const big = r.heat > 0.86
              burst(r.x, TOP - 2, big ? 34 : 7, big ? 420 : 170, r.tint)
              s.hits.push({ x: r.x, age: big ? 0 : 0.35, tint: r.tint })
              if (big) {
                r.heat = 0.85
                // everything lying nearby gets a kick
                for (const o of s.rocks) if (o !== r && abs(o.x - r.x) < 120 && o.y > TOP - 40) [o.vx, o.vy] = [o.vx + (o.x - r.x) * 2.4, -rand(160, 340)]
              }
              r.vy *= big ? -0.36 : -0.42
              r.vx *= big ? 0.3 : 0.8
            } else r.vy = r.vy > 80 ? r.vy * -0.4 : 0
            r.vx *= exp(-2.2 * q)
            r.va = r.vx / r.r
          } else if (!ledge(r.x) && r.y > TOP - r.r && r.y < h - BELOW && abs(r.x - clamp(r.x, SIDE, right)) < r.r) {
            // down past the corner, never into the side
            r.x = r.x < w / 2 ? SIDE - r.r : right + r.r
            r.vx = 0
          }
        }
        if (burning) r.tail.push(r.x, r.y)
        r.a += r.va * dt
        r.heat = max(0, r.heat - dt * (r.heat > 0.86 ? 0.02 : 0.075))
        if (r.x < r.r && !burning) r.vx = abs(r.vx) * 0.5
        if (r.x > w - r.r && !burning) r.vx = -abs(r.vx) * 0.5
        return r.age < LIFE && r.y < h + 160 && (!burning || (r.x > -260 && r.x < w + 260 && r.y > -500))
      })
      /* rocks are solid to each other */
      for (const a of s.rocks) {
        for (const b of s.rocks) {
          const reach = a.r + b.r
          const dx = b.x - a.x
          const dy = b.y - a.y
          const d = hypot(dx, dy) || 1
          if (a === b || a.x > b.x || d >= reach) continue
          const lap = (reach - d) / 2 / d
          if (a !== s.held) a.x -= dx * lap
          if (b !== s.held) b.x += dx * lap
          const push = ((a.vx - b.vx) * dx + (a.vy - b.vy) * dy) / d
          if (push > 0) {
            a.vx -= (push * 0.8 * dx) / d
            b.vx += (push * 0.8 * dx) / d
          }
        }
      }
    }

    /* ---- drawing ---- */
    ctx.clearRect(0, 0, w, h)
    ctx.lineCap = 'round'
    ctx.save()
    // the sky is behind the element
    ctx.beginPath()
    ctx.rect(0, 0, w, h)
    ctx.rect(SIDE, TOP, right - SIDE, h - TOP - BELOW)
    ctx.clip('evenodd')
    ctx.fillStyle = '#dfe9ff'
    for (let i = 0; i < stars; i++) {
      const x = (i * 137.5 + sin(i * 7) * 40 + 40) % w
      const y = (i * 71.3) % (TOP - 14)
      const big = i % 9 === 0
      ctx.globalAlpha = (big ? 1 : 0.65) * (0.6 + 0.4 * sin(i * 3 + (reduced ? 0 : t * (0.6 + (i % 4) * 0.3)))) * clamp(y / 40, 0.2, 1)
      ctx.beginPath()
      ctx.arc(x, y, big ? 1.9 : 1.15, 0, 7)
      ctx.fill()
    }
    ctx.globalAlpha = 1
    for (const r of s.rocks) {
      const n = r.tail.length / 2
      if (n < 2) continue
      ctx.globalCompositeOperation = 'lighter'
      for (const [wide, c, a] of [[2.3, tint(r.tint), 0.3], [1.35, tint(r.tint), 0.75], [0.6, '#fff', 0.95]] as const) {
        ctx.fillStyle = c
        ctx.globalAlpha = a
        ctx.beginPath() // a long taper through the last positions
        for (const side of [-1, 1]) {
          for (let k = 0; k < n; k++) {
            const i = side < 0 ? k : n - 1 - k
            const j = min(n - 2, i)
            const u = atan2(r.tail[j * 2 + 3] - r.tail[j * 2 + 1], r.tail[j * 2 + 2] - r.tail[j * 2]) + (side * PI) / 2
            const half = r.r * wide * 0.5 * (i / (n - 1)) ** 1.3
            ctx.lineTo(r.tail[i * 2] + cos(u) * half, r.tail[i * 2 + 1] + sin(u) * half)
          }
        }
        ctx.fill()
      }
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = 1
    }
    ctx.restore()

    s.hits = s.hits.filter((o) => {
      o.age += dt
      const u = o.age / 0.6
      if (u >= 1 || reduced) return false
      const R = 30 + 95 * u
      const g = ctx.createRadialGradient(o.x, TOP, 0, o.x, TOP, R)
      g.addColorStop(0, `rgba(255,250,230,${(1 - u) ** 2})`)
      g.addColorStop(0.35, `rgba(255,170,80,${(1 - u) ** 2 * 0.6})`)
      g.addColorStop(1, 'rgba(255,120,40,0)')
      ctx.globalCompositeOperation = 'lighter'
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(o.x, TOP, R, PI, 0)
      ctx.fill()
      ctx.globalCompositeOperation = 'source-over'
      ctx.strokeStyle = tint(o.tint)
      ctx.globalAlpha = 1 - u
      ctx.lineWidth = 3 * (1 - u) + 0.5
      ctx.beginPath()
      ctx.arc(o.x, TOP, R, PI, 0)
      ctx.stroke()
      ctx.globalAlpha = 1
      return true
    })
    for (const r of s.rocks) paint(ctx, r, rock, tint(r.tint), clamp((h - r.y) / 50, 0, 1) * clamp((LIFE - r.age) / 1.2, 0, 1))
    ctx.lineWidth = 2
    s.sparks = s.sparks.filter((k) => {
      if (reduced) return false
      k.age += dt * 1.5
      k.vy += 800 * dt
      k.x += k.vx * dt
      k.y += k.vy * dt
      if (ledge(k.x) && k.y > TOP) [k.y, k.vy] = [TOP, k.vy * -0.4]
      ctx.globalAlpha = max(0, 1 - k.age)
      ctx.strokeStyle = k.age < 0.3 ? '#fff' : tint(k.tint)
      ctx.beginPath()
      ctx.moveTo(k.x, k.y)
      ctx.lineTo(k.x - k.vx * 0.026, k.y - k.vy * 0.026)
      ctx.stroke()
      return k.age < 1
    })
    ctx.globalAlpha = 1
    return !reduced && (rate > 0 || stars > 0 || s.rocks.length + s.sparks.length + s.hits.length > 0)
  }

  const { ref } = useAnticCanvas(draw, enabled)
  useEffect(() => {
    // the swipe became a scroll: it was no wish
    const drop = () => void (s.aim = null)
    addEventListener('pointercancel', drop)
    return () => removeEventListener('pointercancel', drop)
  }, [])
  useGrab(ref, enabled, (x, y) => (s.held ? 'grabbing' : find(x, y) ? 'grab' : sky(x, y) && 'pointer'))

  return (
    <AnticHost canvasRef={ref} bleed={[TOP, SIDE, BELOW, SIDE]} className={className} style={style}>
      {children}
    </AnticHost>
  )
}

/** A lump of rock: the colder it gets, the more of the stone you see. */
function paint(ctx: CanvasRenderingContext2D, o: Rock, rock: string, glow: string, alpha: number) {
  const { r, heat } = o
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.translate(o.x, o.y)
  if (heat > 0.05) {
    const R = r * (1.4 + heat * 1.6)
    const g = ctx.createRadialGradient(0, 0, r * 0.5, 0, 0, R)
    g.addColorStop(0, heat > 0.86 ? '#fff' : `rgba(255,120,30,${heat})`)
    g.addColorStop(1, 'rgba(255,90,20,0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(0, 0, R, 0, 7)
    ctx.fill()
  }
  ctx.rotate(o.a)
  ctx.beginPath()
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * PI * 2
    const d = r * (0.92 + 0.13 * sin(i * 2.7 + o.tint))
    ctx.lineTo(cos(a) * d, sin(a) * d)
  }
  ctx.closePath()
  ctx.fillStyle = rock
  ctx.fill()
  ctx.rotate(-o.a) // light stays above
  const g = ctx.createRadialGradient(-r * 0.4, -r * 0.5, 0, 0, 0, r * 1.2)
  g.addColorStop(0, 'rgba(255,255,255,.5)')
  g.addColorStop(0.5, 'rgba(255,255,255,0)')
  g.addColorStop(1, 'rgba(10,0,20,.6)')
  ctx.fillStyle = g
  ctx.fill()
  ctx.rotate(o.a)
  // craters, and cracks that still glow
  ctx.fillStyle = 'rgba(15,5,20,.35)'
  for (const [x, y, k] of [[0.35, -0.2, 0.22], [-0.3, 0.4, 0.17], [-0.4, -0.3, 0.12]]) {
    ctx.beginPath()
    ctx.arc(x * r, y * r, k * r, 0, 7)
    ctx.fill()
  }
  if (heat > 0.02) {
    ctx.globalAlpha = alpha * min(1, heat * 1.6)
    ctx.strokeStyle = heat > 0.6 ? '#ffe9a8' : '#ff7a2e'
    ctx.lineWidth = r * 0.14
    ctx.beginPath()
    ctx.moveTo(-r * 0.75, -r * 0.1)
    ctx.lineTo(-r * 0.2, r * 0.12)
    ctx.lineTo(r * 0.1, -r * 0.25)
    ctx.lineTo(r * 0.7, r * 0.2)
    ctx.moveTo(-r * 0.2, r * 0.12)
    ctx.lineTo(r * 0.05, r * 0.7)
    ctx.stroke()
  }
  if (heat > 0.86) {
    ctx.globalAlpha = alpha * 0.8
    ctx.fillStyle = '#fff'
    ctx.shadowColor = glow
    ctx.shadowBlur = 18
    ctx.beginPath()
    ctx.arc(0, 0, r * 0.95, 0, 7)
    ctx.fill()
  }
  ctx.restore()
}

/** Cursor and touch manners: a press on the toy must not select text, and holding a piece of it must not scroll the page. */
function useGrab(
  ref: RefObject<HTMLCanvasElement | null>,
  on: boolean,
  hit: (x: number, y: number) => string | false | undefined,
) {
  const latest = useRef(hit)
  latest.current = hit
  useEffect(() => {
    if (!on) return
    const root = document.documentElement.style
    let shown = ''
    const at = (p: MouseEvent | Touch) => {
      const r = ref.current!.getBoundingClientRect()
      return latest.current(p.clientX - r.left, p.clientY - r.top) || ''
    }
    /** Where a finger landed on the sky, then true once it is a throw. */
    let aim: Touch | boolean = false
    const press = (e: MouseEvent | TouchEvent) => {
      aim = false
      if (isCovered(e, ref.current)) return
      const touch = 'touches' in e && e.touches[0]
      const c = at(touch || (e as MouseEvent))
      // a finger still scrolls the page, unless it lands on a rock
      if (touch && c === 'pointer') aim = touch
      else if (c) e.preventDefault()
    }
    const swipe = (e: TouchEvent) => {
      const { clientX, clientY } = e.touches[0]
      // sideways it throws a meteor, up and down it scrolls
      aim = !!aim && !e.touches[1] && (aim === true || abs(clientX - aim.clientX) > abs(clientY - aim.clientY))
      if (aim) e.preventDefault()
    }
    const move = (e: PointerEvent) => {
      const c = at(e)
      if (c !== shown) root.cursor = shown = c
    }
    addEventListener('mousedown', press)
    addEventListener('touchstart', press, { passive: false })
    addEventListener('touchmove', swipe, { passive: false })
    addEventListener('pointermove', move)
    return () => {
      removeEventListener('mousedown', press)
      removeEventListener('touchstart', press)
      removeEventListener('touchmove', swipe)
      removeEventListener('pointermove', move)
      if (shown) root.cursor = ''
    }
  }, [on])
}
