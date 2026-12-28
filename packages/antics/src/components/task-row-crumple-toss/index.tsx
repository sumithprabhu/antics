import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { AnticOverlay, clamp, lerp, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'

export interface TaskRowCrumpleTossProps extends AnticProps {
  /** A list with checkboxes in its rows, and the counter the balls go into. */
  children: ReactNode
  /** CSS selector for a row. Default `"li"`. */
  row?: string
  /** CSS selector for the counter. Default `"[data-counter]"`. */
  counter?: string
  /** Radius of the paper ball in px. Default 21. */
  size?: number
  /** Paper colour. Default `"#fbf3dc"`. */
  paper?: string
  /** Colour of the writing on the paper. Default `"#2b2f3a"`. */
  ink?: string
  /** Seconds the throw takes. Default 0.95. */
  flight?: number
  /** Called when a row has become a ball: remove the row here. */
  onToss?: (row: Element) => void
  /** Called when a ball drops into the counter: count it here. */
  onLand?: () => void
  className?: string
  style?: CSSProperties
}

interface Ball {
  x: number
  y: number
  vx: number
  vy: number
  a: number
  /** 0 is the flat row, 1 the ball. */
  m: number
  w: number
  h: number
  text: string
  font: string
  /** Which side the row's text starts from. */
  dir: CanvasDirection
  is: 'crush' | 'aim' | 'fly' | 'held' | 'loose' | 'in'
  t: number
  still: number
  bump: Float32Array
  row: Element
}
interface Bit {
  x: number
  y: number
  vx: number
  vy: number
  a: number
  age: number
}

const N = 20
const G = 1700
const { abs, cos, hypot, min, PI, sin } = Math

/**
 * Tick a task and its row crumples into a paper ball that sails into the
 * counter. Catch it in the air and take the shot yourself.
 */
export function TaskRowCrumpleToss({
  children,
  row = 'li',
  counter = '[data-counter]',
  size = 21,
  paper = '#fbf3dc',
  ink = '#2b2f3a',
  flight = 0.95,
  onToss,
  onLand,
  className,
  style,
  ...schedule
}: TaskRowCrumpleTossProps) {
  const enabled = useEnabled(schedule)
  const host = useRef<HTMLDivElement | null>(null)
  const hit = useRef<HTMLSpanElement | null>(null)
  const s = useRef({ balls: [] as Ball[], bits: [] as Bit[], ring: 1, rx: 0, ry: 0 }).current

  const draw = ({ ctx, canvas, w, h, dt, pointer, reduced }: Frame) => {
    ctx.clearRect(0, 0, w, h)
    const goal = find(host.current, counter)
    const c = canvas.getBoundingClientRect()
    const g = goal?.getBoundingClientRect()
    const gx = g ? g.left - c.left + g.width / 2 : w / 2
    const gy = g ? g.top - c.top + g.height / 2 : 0
    const mouth = Math.max(34, (g?.width ?? 0) / 2 + 12)

    for (const b of s.balls) {
      const x0 = b.x
      const y0 = b.y
      b.t += dt
      if (b.is === 'crush') {
        // squeezes in jerks, the way a hand does it
        const u = min(1, b.t / 0.5)
        b.m = reduced ? 1 : min(1, u + sin(u * PI * 3) * 0.07)
        b.a = sin(b.t * 34) * 0.09 * (1 - u)
        if (u === 1 || reduced) {
          b.m = 1
          b.is = 'aim'
          b.t = 0
          onToss?.(b.row)
        }
      } else if (b.is === 'aim') {
        if (b.t > 0.12 || reduced) {
          if (reduced) land(b, gx, gy, true)
          else {
            b.is = 'fly'
            b.t = 0
            b.vx = (gx - b.x) / flight
            b.vy = (gy - b.y - 0.5 * G * flight * flight) / flight
          }
        }
      } else if (b.is === 'held') {
        const k = min(1, dt * 28)
        b.x += (pointer.x - b.x) * k
        b.y += (pointer.y - b.y) * k
        b.a += pointer.vx * dt * 0.01
        if (!pointer.down) {
          b.is = 'loose'
          b.vx = clamp(pointer.vx, -1700, 1700)
          b.vy = clamp(pointer.vy, -1700, 1700)
          b.still = 0
        }
      } else if (b.is !== 'in') {
        b.vy += G * dt
        b.x += b.vx * dt
        b.y += b.vy * dt
        b.a += b.vx * dt * 0.022
        if (b.is === 'loose') {
          if (b.x < size || b.x > w - size) {
            b.x = clamp(b.x, size, w - size)
            b.vx *= -0.6
          }
          if (b.y > h - size) {
            b.y = h - size
            b.vy *= -0.55
            b.vx *= 0.8
            if (abs(b.vy) < 90) b.vy = 0
          }
          if (!b.vy) b.still += dt
          // a miss is not the end: it hops up and tries again
          if (b.still > 0.35) {
            b.is = 'aim'
            b.t = 0
          }
        }
        // the segment since the last frame, so a hard throw cannot skip the counter
        const dx = b.x - x0
        const dy = b.y - y0
        const u = clamp(((gx - x0) * dx + (gy - y0) * dy) / (dx * dx + dy * dy || 1), 0, 1)
        const near = hypot(x0 + dx * u - gx, y0 + dy * u - gy)
        if (b.is === 'fly' ? b.t >= flight : near < mouth) land(b, gx, gy)
      } else {
        b.m = b.t / 0.16
        b.x = lerp(b.x, gx, min(1, dt * 20))
        b.y = lerp(b.y, gy, min(1, dt * 20))
      }
    }
    s.balls = s.balls.filter((b) => b.is !== 'in' || b.t < 0.16)

    if (s.ring < 1) {
      s.ring = min(1, s.ring + dt * 2.6)
      ctx.globalAlpha = 1 - s.ring
      ctx.strokeStyle = paper
      ctx.lineWidth = 5 * (1 - s.ring)
      ctx.beginPath()
      ctx.arc(s.rx, s.ry, mouth * (0.7 + s.ring * 1.1), 0, 7)
      ctx.stroke()
      ctx.globalAlpha = 1
    }
    for (const b of s.balls) sheet(ctx, b)
    ctx.fillStyle = paper
    for (let i = s.bits.length - 1; i >= 0; i--) {
      const b = s.bits[i]
      b.age += dt * 1.5
      if (b.age >= 1) {
        s.bits.splice(i, 1)
        continue
      }
      b.vy += 700 * dt
      b.x += b.vx * dt
      b.y += b.vy * dt
      b.a += dt * 9
      ctx.save()
      ctx.globalAlpha = 1 - b.age
      ctx.translate(b.x, b.y)
      ctx.rotate(b.a)
      ctx.fillRect(-3, -2, 6, 4)
      ctx.restore()
    }

    const top = s.balls.filter((b) => b.is !== 'crush' && b.is !== 'in').pop()
    if (hit.current) {
      hit.current.style.display = top ? '' : 'none'
      if (top) hit.current.style.transform = `translate(${top.x - 36}px,${top.y - 36}px)`
    }
    return s.balls.length + s.bits.length > 0 || s.ring < 1
  }

  const land = (b: Ball, gx: number, gy: number, quiet = false) => {
    b.is = 'in'
    b.t = 0
    if (!quiet) {
      s.ring = 0
      s.rx = gx
      s.ry = gy
      for (let i = 0; i < 18; i++) s.bits.push({ x: gx, y: gy, vx: rand(-220, 220), vy: rand(-330, -60), a: rand(0, 6), age: 0 })
      find(host.current, counter)?.animate(
        [{ transform: 'none' }, { transform: 'translateY(7px) scale(1.18,.8)' }, { transform: 'translateY(-6px) scale(.92,1.14)' }, { transform: 'scale(1.05,.97)' }, { transform: 'none' }],
        { duration: 460, easing: 'ease-out' },
      )
    }
    onLand?.()
  }

  /** The row as a sheet of paper, somewhere between flat and a ball. */
  const sheet = (ctx: CanvasRenderingContext2D, b: Ball) => {
    const m = b.is === 'in' ? 1 : b.m
    const f = b.is === 'in' ? 1 - b.m * 0.8 : 1
    const X: number[] = []
    const Y: number[] = []
    for (let i = 0; i < N; i++) {
      // walk round the rectangle, and round the ball
      const a = (i / N) * PI * 2 - PI * 0.75
      const side = Math.floor((i / N) * 4)
      const u = ((i / N) * 4 - side) * 2 - 1
      const px = [u, 1, -u, -1][side]
      const py = [-1, u, 1, -u][side]
      const crush = sin(m * PI)
      const r = size * (0.86 + b.bump[i] * 0.24)
      X[i] = lerp(px * b.w * 0.5, cos(a) * r, m) + (b.bump[i] - 0.5) * 16 * crush
      Y[i] = lerp(py * b.h * 0.5, sin(a) * r, m) + (b.bump[N - 1 - i] - 0.5) * 26 * crush
    }
    ctx.save()
    ctx.translate(b.x, b.y)
    ctx.rotate(b.a)
    ctx.scale(f, f)
    ctx.beginPath()
    for (let i = 0; i < N; i++) ctx.lineTo(X[i], Y[i])
    ctx.closePath()
    ctx.fillStyle = paper
    ctx.shadowColor = 'rgba(0,0,0,.4)'
    ctx.shadowBlur = 10
    ctx.shadowOffsetY = 5
    ctx.fill()
    ctx.shadowColor = 'transparent'
    ctx.clip()
    if (m < 0.8) {
      ctx.save()
      ctx.globalAlpha = 1 - m / 0.8
      ctx.scale(lerp(1, 0.25, m), 1)
      ctx.fillStyle = ink
      ctx.font = b.font
      ctx.textBaseline = 'middle'
      ctx.direction = b.dir
      ctx.fillText(b.text, (b.w / 2 - 16) * (b.dir === 'rtl' ? 1 : -1), 0)
      ctx.restore()
    }
    // creases: facets between the rim and a few inner points, each lit differently
    const deep = min(1, m * 1.6)
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N
      const k = (i * 7 + 3) % N
      const q = b.bump[k]
      ctx.fillStyle = q > 0.5 ? `rgba(255,255,255,${(q - 0.5) * deep})` : `rgba(70,50,20,${(0.5 - q) * 0.75 * deep})`
      ctx.beginPath()
      ctx.moveTo(X[i], Y[i])
      ctx.lineTo(X[j], Y[j])
      ctx.lineTo(X[k] * 0.35, Y[k] * 0.35)
      ctx.fill()
      ctx.strokeStyle = `rgba(90,70,40,${0.22 * deep})`
      ctx.lineWidth = 0.8
      ctx.stroke()
    }
    const g = ctx.createRadialGradient(-size * 0.4, -size * 0.5, 2, 0, 0, size * 1.15)
    g.addColorStop(0, 'rgba(255,255,255,.35)')
    g.addColorStop(0.5, 'rgba(0,0,0,0)')
    g.addColorStop(1, 'rgba(40,25,0,.5)')
    ctx.globalAlpha = m > 0.85 ? (m - 0.85) / 0.15 : 0
    ctx.fillStyle = g
    ctx.fillRect(-size * 2, -size * 2, size * 4, size * 4)
    ctx.restore()
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)
  useEffect(() => {
    if (!enabled) s.balls.length = s.bits.length = 0
  }, [enabled])

  return (
    <div
      ref={host}
      data-antic=""
      className={className}
      style={style}
      onChange={(e) => {
        const box = e.target as unknown as HTMLInputElement
        const el = box.type === 'checkbox' && box.checked && enabled ? find(box, row, true) : null
        if (!el || !ref.current || s.balls.length > 7 || s.balls.some((b) => b.row === el && b.is === 'crush')) return
        const c = ref.current.getBoundingClientRect()
        const r = el.getBoundingClientRect()
        const f = getComputedStyle(el)
        s.balls.push({
          x: r.left - c.left + r.width / 2, y: r.top - c.top + r.height / 2,
          vx: 0, vy: 0, a: 0, m: 0, w: r.width, h: r.height,
          text: (el.textContent ?? '').trim(), font: `${f.fontWeight} ${f.fontSize} ${f.fontFamily}`, dir: f.direction as CanvasDirection,
          is: 'crush', t: 0, still: 0, bump: Float32Array.from({ length: N }, () => Math.random()), row: el,
        })
        // the paper takes the row's place, and the row closes up behind it
        el.animate(
          [{ opacity: 0, height: `${r.height}px`, overflow: 'hidden' }, { opacity: 0, height: `${r.height}px`, offset: 0.6 }, { opacity: 0, height: 0, paddingTop: 0, paddingBottom: 0, marginTop: 0, marginBottom: 0, overflow: 'hidden' }],
          { duration: 520 },
        )
        wake()
      }}
    >
      {children}
      {enabled && (
        <>
          <AnticOverlay canvasRef={ref} />
          <span
            ref={hit}
            onPointerDown={(e) => {
              const b = s.balls.filter((b) => b.is !== 'crush' && b.is !== 'in').pop()
              if (e.button || !b) return
              b.is = 'held'
              wake()
            }}
            style={{ position: 'fixed', left: 0, top: 0, width: 72, height: 72, borderRadius: 36, cursor: 'grab', touchAction: 'none', zIndex: 9999, display: 'none', userSelect: 'none' }}
          />
        </>
      )}
    </div>
  )
}

/** A selector that is empty or half typed must not throw. */
function find(el: Element | null, selector: string, up = false) {
  try {
    return (up ? el?.closest(selector) : el?.querySelector(selector)) ?? null
  } catch {
    return null
  }
}
