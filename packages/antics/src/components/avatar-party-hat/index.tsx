import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, clamp, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'

export interface AvatarPartyHatProps extends AnticProps {
  /** The avatar that wears the hat. */
  children: ReactNode
  /** Hat height compared with the avatar. Default 1. */
  scale?: number
  /** Hat colour. Default `"#7c5cff"`. */
  color?: string
  /** Stripe colour. Default `"#ffd166"`. */
  stripe?: string
  /** Colour of the pompom. Default `"#ff5d8f"`. */
  pompom?: string
  /** How crooked it sits, in degrees. Default 14. */
  tilt?: number
  /** Seconds it lies around before it hops back on. Default 1. */
  wait?: number
  /** Called when the hat comes off and when it is back on. */
  onHat?: (on: boolean) => void
  className?: string
  style?: CSSProperties
}

interface Bit {
  x: number
  y: number
  vx: number
  vy: number
  a: number
  c: number
  age: number
}

const X = 520 // canvas reach to each side
const UP = 260
const DOWN = 160
const { abs, cos, exp, hypot, max, min, PI, sin } = Math

/**
 * A party hat drops onto the avatar and lands a little crooked. Knock it off
 * or throw it: it tumbles along the bar the avatar sits in, then hops back on.
 */
export function AvatarPartyHat({
  children,
  scale = 1,
  color = '#7c5cff',
  stripe = '#ffd166',
  pompom = '#ff5d8f',
  tilt = 14,
  wait = 1,
  onHat,
  className,
  style,
  ...schedule
}: AvatarPartyHatProps) {
  const enabled = useEnabled(schedule)
  const host = useRef<HTMLDivElement | null>(null)
  const hit = useRef<HTMLButtonElement | null>(null)
  const s = useRef({
    mode: 'drop' as 'drop' | 'worn' | 'held' | 'free' | 'hop',
    // (x, y) is the middle of the hat
    x: 0,
    y: -1e4,
    vx: 0,
    vy: 0,
    a: 0,
    va: 0,
    squash: 0,
    vs: 0,
    still: 0,
    from: [0, 0, 0],
    u: 0,
    gx: 0,
    gy: 0,
    moved: 0,
    bits: [] as Bit[],
  }).current

  const off = () => {
    if (s.mode === 'worn') onHat?.(false)
  }

  const draw = ({ ctx, canvas, w, h, dt, pointer, reduced }: Frame) => {
    ctx.clearRect(0, 0, w, h)
    const aw = w - X * 2
    if (aw <= 0) return false // no room yet, as at the start of a dialog that scales in
    const H = aw * scale
    const half = H * 0.38
    const lean = (tilt * PI) / 180
    // where it sits: the brim just below the top of the head
    const hx = w / 2 + sin(lean) * aw * 0.32
    const hy = UP + aw * 0.17 - cos(lean) * H * 0.5
    // the room it can bounce in is the element around the avatar
    const c = canvas.getBoundingClientRect()
    const p = (host.current?.parentElement ?? canvas).getBoundingClientRect()
    const x0 = clamp(p.left - c.left, 0, w / 2 - half) + half
    const x1 = clamp(p.right - c.left, w / 2 + half, w) - half
    const floor = clamp(p.bottom - c.top, UP + aw * 0.8, h)

    const land = () => {
      s.mode = 'worn'
      s.x = hx
      s.y = hy
      s.a = s.a - Math.round(s.a / (2 * PI)) * 2 * PI
      s.vs = -7
      s.va = rand(-3, 3)
      if (!reduced)
        for (let i = 0; i < 26; i++)
          s.bits.push({ x: hx + rand(-0.3, 0.3) * aw, y: hy + H * 0.4, vx: rand(-190, 190), vy: rand(-300, -50), a: rand(0, 6), c: i % 3, age: 0 })
      onHat?.(true)
    }

    if (reduced) {
      if (s.mode === 'held' && !pointer.down) s.mode = 'free'
      else if (s.mode === 'free') s.mode = 'hop'
      if (s.mode === 'hop' || s.mode === 'drop') land()
      if (s.mode === 'worn') s.a = lean
    }
    if (s.y < -9e3) {
      s.x = hx
      s.y = -H
      s.a = -0.5
      s.va = 1
    }

    if (s.mode === 'held') {
      if (!pointer.down) {
        s.mode = 'free'
        s.still = 0
        s.vx = clamp(pointer.vx, -1100, 1100)
        s.vy = clamp(pointer.vy, -1000, 1000)
        // a plain click flips it into the air
        if (s.moved < 6) {
          s.vx = rand(80, 200) * (Math.random() < 0.5 ? -1 : 1)
          s.vy = -470
        }
        s.va = clamp(s.vx * 0.022, -14, 14)
      } else {
        const k = reduced ? 1 : min(1, dt * 28)
        const tx = clamp(pointer.x - s.gx, half, w - half)
        const ty = clamp(pointer.y - s.gy, half, h - half)
        s.moved += hypot(tx - s.x, ty - s.y)
        s.vx = ((tx - s.x) * k) / max(dt, 0.004)
        s.x += (tx - s.x) * k
        s.y += (ty - s.y) * k
        s.a += (clamp(s.vx * 0.0006, -0.6, 0.6) - s.a) * k
      }
    } else if (s.mode === 'drop') {
      s.vy += 1500 * dt
      s.y += s.vy * dt
      s.a += (lean - s.a) * min(1, dt * 7)
      s.x = hx
      if (s.y >= hy) land()
    } else if (s.mode === 'free') {
      s.vy += 1700 * dt
      s.x += s.vx * dt
      s.y += s.vy * dt
      s.a += s.va * dt
      if (s.x < x0 || s.x > x1) {
        s.x = clamp(s.x, x0, x1)
        s.vx *= -0.55
        s.va *= -0.6
      }
      // a cone rests on its side: how far its middle is from the floor depends on how it lies
      const r = H * (0.5 * abs(cos(s.a)) + 0.3 * abs(sin(s.a)))
      if (s.y + r > floor) {
        s.y = floor - r
        if (s.vy > 0) {
          if (s.vy > 160) s.vs = -s.vy * 0.006
          s.vy *= -0.5
          s.vx *= 0.82
          s.va = s.va * 0.7 + s.vx * 0.006
          if (abs(s.vy) < 70) s.vy = 0
        }
        s.vx *= exp(-dt * 2.2)
        // tips over onto its side
        const side = (Math.round(s.a / PI - 0.5) + 0.5) * PI + 0.28 * (sin(s.a) > 0 ? 1 : -1)
        s.va += ((side - s.a) * 60 - s.va * 7) * dt
        if (hypot(s.vx, s.vy) < 30) s.still += dt
        if (s.still > wait) {
          s.mode = 'hop'
          s.from = [s.x, s.y, s.a]
          s.u = 0
        }
      }
    } else if (s.mode === 'hop') {
      s.u = min(1, s.u + dt / 0.75)
      const u = s.u
      const [fx, fy, fa] = s.from
      s.x = fx + (hx - fx) * u
      s.y = fy + (hy - fy) * u - 4 * (90 + H) * u * (1 - u)
      const end = lean + 2 * PI * (hx > fx ? 1 : -1) + Math.round(fa / (2 * PI)) * 2 * PI
      s.a = fa + (end - fa) * u
      if (u === 1) land()
    } else {
      // worn: a loose spring, so it wobbles when brushed
      if (pointer.inside && hypot(pointer.x - s.x, pointer.y - s.y) < H * 0.6) s.va += clamp(pointer.vx, -900, 900) * dt * 0.05
      s.va += ((lean - s.a) * 130 - s.va * 7) * dt
      s.a += s.va * dt
      s.x = hx + sin(s.a - lean) * H * 0.45
      s.y = hy
    }
    s.vs += (-s.squash * 260 - s.vs * 13) * dt
    s.squash = reduced ? 0 : clamp(s.squash + s.vs * dt, -0.35, 0.35)

    hat(ctx, H)
    for (let i = s.bits.length - 1; i >= 0; i--) {
      const b = s.bits[i]
      b.age += dt / 1.1
      if (b.age > 1) {
        s.bits.splice(i, 1)
        continue
      }
      b.vy += 620 * dt
      b.x += b.vx * dt
      b.y += b.vy * dt
      b.a += dt * 8
      ctx.save()
      ctx.globalAlpha = min(1, 2 * (1 - b.age))
      ctx.translate(b.x, b.y)
      ctx.rotate(b.a)
      ctx.fillStyle = [color, stripe, pompom][b.c]
      ctx.fillRect(-3.5, -2, 7, 4)
      ctx.restore()
    }
    if (hit.current) hit.current.style.transform = `translate(${s.x - X - H * 0.42}px,${s.y - UP - H * 0.55}px) rotate(${s.a.toFixed(3)}rad)`
    if (reduced) return s.mode === 'free'
    return s.mode !== 'worn' || s.bits.length > 0 || abs(s.va) + abs(s.vs) > 0.03 || abs(s.a - lean) > 0.01
  }

  const hat = (ctx: CanvasRenderingContext2D, H: number) => {
    const W = H * 0.4 // half width of the brim
    ctx.save()
    ctx.translate(s.x, s.y)
    ctx.rotate(s.a)
    ctx.translate(0, H * 0.5)
    ctx.scale(1 - s.squash * 0.7, 1 + s.squash)
    ctx.beginPath()
    ctx.moveTo(-H * 0.02, -H * 0.94)
    ctx.lineTo(H * 0.02, -H * 0.94)
    ctx.lineTo(W, -H * 0.08)
    ctx.quadraticCurveTo(0, H * 0.1, -W, -H * 0.08)
    ctx.fillStyle = color
    ctx.fill()
    ctx.save()
    ctx.clip()
    ctx.strokeStyle = stripe
    ctx.lineWidth = H * 0.085
    for (let i = 0; i < 5; i++) {
      ctx.beginPath()
      ctx.moveTo(-W * 1.2, -H * (0.02 + i * 0.22))
      ctx.quadraticCurveTo(0, H * (0.06 - i * 0.22), W * 1.2, -H * (0.2 + i * 0.22))
      ctx.stroke()
    }
    const g = ctx.createLinearGradient(-W, 0, W, 0)
    g.addColorStop(0, 'rgba(255,255,255,.1)')
    g.addColorStop(0.3, 'rgba(255,255,255,.42)')
    g.addColorStop(0.55, 'rgba(255,255,255,0)')
    g.addColorStop(1, 'rgba(10,0,50,.45)')
    ctx.fillStyle = g
    ctx.fillRect(-W, -H, W * 2, H * 1.2)
    ctx.restore()
    // fluffy trim and pompom
    ctx.fillStyle = '#fff'
    ctx.beginPath()
    for (let i = 0; i <= 8; i++) {
      const u = i / 4 - 1
      ctx.moveTo(u * W, 0)
      ctx.arc(u * W, -H * 0.08 + H * 0.085 * (1 - u * u), H * 0.06, 0, 7)
    }
    ctx.fill()
    ctx.fillStyle = pompom
    ctx.beginPath()
    for (let i = 0; i < 9; i++) {
      const a = i * 0.7
      ctx.moveTo(0, -H * 0.95)
      ctx.arc(cos(a) * H * 0.055, -H * 0.95 + sin(a) * H * 0.055, H * 0.055, 0, 7)
    }
    ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,.5)'
    ctx.beginPath()
    ctx.arc(-H * 0.035, -H * 0.99, H * 0.028, 0, 7)
    ctx.fill()
    ctx.restore()
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)
  useEffect(() => {
    if (!enabled) return
    s.mode = 'drop'
    s.y = -1e4
    s.vy = 0
    s.bits.length = 0
  }, [enabled])

  return (
    <AnticHost canvasRef={ref} hostRef={host} bleed={[UP, X, DOWN, X]} className={className} style={{ display: 'inline-block', lineHeight: 0, ...style }}>
      {children}
      {enabled && (
        <button
          ref={hit}
          type="button"
          aria-label="Knock the party hat off"
          onPointerDown={(e) => {
            if (e.button) return
            const r = ref.current!.getBoundingClientRect()
            off()
            s.gx = e.clientX - r.left - s.x
            s.gy = e.clientY - r.top - s.y
            s.moved = 0
            s.mode = 'held'
            wake()
          }}
          onClick={(e) => {
            if (e.detail || s.mode !== 'worn') return
            off()
            s.mode = 'free'
            s.still = 0
            s.vx = 260
            s.vy = -470
            s.va = 6
            wake()
          }}
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            // sized in the avatar's own units, so it needs no measuring
            width: `${scale * 84}%`,
            height: `${scale * 110}%`,
            padding: 0,
            border: 0,
            background: 'none',
            cursor: 'grab',
            touchAction: 'none',
            zIndex: 2,
          }}
        />
      )}
    </AnticHost>
  )
}
