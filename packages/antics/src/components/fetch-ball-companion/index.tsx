import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, TAU, clamp, lerp, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'

export interface FetchBallCompanionProps extends AnticProps {
  /** The area the dog lives in. It runs along the bottom edge. */
  children: ReactNode
  /** Coat colour. */
  color?: string
  /** Colour of the ears and the patch. */
  patchColor?: string
  /** Collar colour. */
  collarColor?: string
  /** Ball colour. */
  ballColor?: string
  /** Height of the dog in px. Default 74. */
  size?: number
  /** How much speed the ball keeps when it bounces, 0 to 0.95. Default 0.72. */
  bounce?: number
  /** Running speed in px/s. Default 520. */
  speed?: number
  /** CSS selector for the elements (inside the area) the ball bounces off. */
  surfaces?: string
  /** Called each time the ball is brought back. */
  onFetch?: (total: number) => void
  className?: string
  style?: CSSProperties
}

const SURFACES = '[data-solid], button, input, textarea, select'
const GRAVITY = 1500

/**
 * A puppy with a ball. Pick the ball up and throw it, or double-click
 * anywhere to toss it from there: it bounces off the real cards and buttons
 * while the puppy tears after it, leaps, catches it and brings it back.
 */
export function FetchBallCompanion({
  children,
  color = '#f0b26b',
  patchColor = '#a9642f',
  collarColor = '#ff4d5e',
  ballColor = '#c6f135',
  size = 74,
  bounce = 0.72,
  speed = 520,
  surfaces = SURFACES,
  onFetch,
  className,
  style,
  ...schedule
}: FetchBallCompanionProps) {
  const enabled = useEnabled(schedule)
  const hostRef = useRef<HTMLDivElement | null>(null)
  const s = useRef({
    w: 0,
    h: 0,
    /** Ball. */
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    spin: 0,
    mode: 'rest' as 'rest' | 'held' | 'fly' | 'mouth',
    /** Dog: where its front paws are, its height off the ground and its gait. */
    dx: 0,
    dv: 0,
    dy: 0,
    dvy: 0,
    face: -1,
    gait: 0,
    sit: 1,
    react: 0,
    home: 0,
    wag: 0,
    px: 0,
    py: 0,
    count: 0,
    toss: false,
    box: [] as DOMRect[],
    scanned: -1e9,
  }).current
  const R = clamp(size * 0.15, 7, 20)

  const drawBall = (ctx: CanvasRenderingContext2D, x: number, y: number) => {
    ctx.save()
    ctx.translate(x, y)
    const g = ctx.createRadialGradient(-R * 0.35, -R * 0.45, 0, 0, 0, R)
    g.addColorStop(0, `color-mix(in srgb,${ballColor},#fff 55%)`)
    g.addColorStop(0.5, ballColor)
    g.addColorStop(1, `color-mix(in srgb,${ballColor},#000 30%)`)
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(0, 0, R, 0, TAU)
    ctx.fill()
    ctx.clip()
    ctx.rotate(s.spin)
    ctx.strokeStyle = 'rgba(255,255,255,.9)'
    ctx.lineWidth = R * 0.17
    ctx.beginPath()
    ctx.arc(-R * 1.15, 0, R * 0.85, 0, TAU)
    ctx.moveTo(R * 2, 0)
    ctx.arc(R * 1.15, 0, R * 0.85, 0, TAU)
    ctx.stroke()
    ctx.restore()
  }

  /** Drawn facing right, one unit tall, standing on y = 0. */
  const drawDog = (ctx: CanvasRenderingContext2D, ground: number, look: number, happy: boolean) => {
    const u = size
    const run = clamp(Math.abs(s.dv) / 260, 0, 1)
    const up = s.dy < -2
    const shade = `color-mix(in srgb,${color},#3a1600 24%)`
    const light = `color-mix(in srgb,${color},#fff 55%)`
    ctx.save()
    ctx.translate(s.dx, ground)
    ctx.fillStyle = 'rgba(0,0,0,.28)'
    ctx.beginPath()
    ctx.ellipse(-s.face * u * 0.18, 0, u * 0.42 * (1 + s.dy / 400), u * 0.05, 0, 0, TAU)
    ctx.fill()
    ctx.translate(0, s.dy)
    ctx.scale(s.face * u, u)
    ctx.lineCap = ctx.lineJoin = 'round'
    const bob = Math.abs(Math.sin(s.gait)) * 0.05 * run
    const sit = s.sit
    ctx.translate(0, -bob)
    if (up) ctx.rotate(clamp(s.dvy / 2200, -0.35, 0.3))

    const leg = (x: number, y: number, a: number, c: string, len = 0.3) => {
      const kx = x + Math.sin(a) * len * 0.5
      const ky = y + Math.cos(a) * len * 0.5
      const bend = Math.max(0, -Math.sin(a)) * 0.35
      ctx.strokeStyle = c
      ctx.lineWidth = 0.115
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(kx, ky)
      const fx = kx + Math.sin(a - bend) * len * 0.5
      const fy = Math.min(ky + Math.cos(a - bend) * len * 0.5, bob - 0.055)
      ctx.lineTo(fx, fy)
      ctx.lineTo(fx + 0.045, fy)
      ctx.stroke()
    }
    const swing = (o: number) => (up ? (o > 2 ? -0.9 : 0.9) : Math.sin(s.gait + o) * 0.85 * run)
    const hipY = lerp(-0.36, -0.19, sit)
    const hipX = lerp(-0.44, -0.33, sit)
    // far legs
    leg(0.02, -0.36, swing(0.5), shade)
    if (sit < 0.5) leg(hipX + 0.05, -0.36, swing(3.6), shade)

    // tail
    ctx.strokeStyle = color
    ctx.lineWidth = 0.085
    const wag = Math.sin(s.wag) * (happy ? 0.16 : 0.04)
    ctx.beginPath()
    ctx.moveTo(hipX - 0.05, hipY - 0.14)
    ctx.quadraticCurveTo(hipX - 0.24, hipY - 0.16, hipX - 0.27 + wag, hipY - 0.42)
    ctx.stroke()

    // body: haunch, belly and chest in one shape
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(0.12, -0.62)
    ctx.quadraticCurveTo(-0.12, -0.6, hipX, hipY - 0.27)
    ctx.quadraticCurveTo(hipX - 0.2, hipY - 0.2, hipX - 0.13, hipY + 0.05)
    ctx.quadraticCurveTo(hipX + 0.02, hipY + 0.13, hipX + 0.18, hipY + 0.07)
    ctx.quadraticCurveTo(-0.1, -0.24, 0.08, -0.27)
    ctx.quadraticCurveTo(0.24, -0.34, 0.12, -0.62)
    ctx.fill()
    ctx.fillStyle = patchColor
    ctx.beginPath()
    ctx.ellipse(lerp(-0.24, -0.24, sit), lerp(-0.56, -0.41, sit), 0.13, 0.09, lerp(0, -0.6, sit), 0, TAU)
    ctx.fill()
    ctx.fillStyle = light
    ctx.beginPath()
    ctx.ellipse(0.11, -0.4, 0.075, 0.14, 0.25, 0, TAU)
    ctx.fill()

    // near legs
    if (sit > 0.5) {
      ctx.fillStyle = color
      ctx.strokeStyle = shade
      ctx.lineWidth = 0.018
      ctx.beginPath()
      ctx.ellipse(hipX + 0.06, -0.19, 0.17, 0.15, -0.3, 0, TAU)
      ctx.fill()
      ctx.beginPath()
      ctx.arc(hipX + 0.06, -0.19, 0.16, -2.2, 0.2)
      ctx.stroke()
      ctx.strokeStyle = color
      ctx.lineWidth = 0.1
      ctx.beginPath()
      ctx.moveTo(hipX + 0.04, bob - 0.055)
      ctx.lineTo(hipX + 0.22, bob - 0.055)
      ctx.stroke()
    } else leg(hipX - 0.03, -0.34, swing(Math.PI), color)
    leg(0.1, -0.36, swing(0), color)

    // collar and tag
    ctx.strokeStyle = collarColor
    ctx.lineWidth = 0.065
    ctx.beginPath()
    ctx.moveTo(-0.03, -0.63)
    ctx.quadraticCurveTo(0.08, -0.52, 0.2, -0.56)
    ctx.stroke()
    ctx.fillStyle = '#ffd75e'
    ctx.beginPath()
    ctx.arc(0.13, -0.49, 0.04, 0, TAU)
    ctx.fill()

    // head
    ctx.translate(0.12, -0.76)
    ctx.rotate(look)
    const open = happy && s.mode !== 'mouth'
    if (open) {
      ctx.fillStyle = '#7a2233'
      ctx.beginPath()
      ctx.ellipse(0.2, 0.12, 0.1, 0.065, 0.15, 0, TAU)
      ctx.fill()
      ctx.fillStyle = '#ff8096'
      ctx.beginPath()
      ctx.ellipse(0.21, 0.17 + Math.sin(s.wag * 0.5) * 0.012, 0.05, 0.075, 0.1, 0, TAU)
      ctx.fill()
    }
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.ellipse(0.02, -0.02, 0.215, 0.2, 0, 0, TAU)
    ctx.fill()
    ctx.fillStyle = light
    ctx.beginPath()
    ctx.ellipse(0.2, 0.05, 0.15, 0.095, 0.08, 0, TAU)
    ctx.fill()
    ctx.fillStyle = '#231815'
    ctx.beginPath()
    ctx.ellipse(0.32, 0.0, 0.048, 0.038, 0.1, 0, TAU)
    ctx.fill()
    ctx.beginPath()
    ctx.ellipse(0.1, -0.06, 0.03, 0.038, 0, 0, TAU)
    ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.beginPath()
    ctx.arc(0.11, -0.075, 0.012, 0, TAU)
    ctx.arc(0.33, -0.012, 0.011, 0, TAU)
    ctx.fill()
    // floppy ear, streaming behind at a run
    ctx.save()
    ctx.translate(-0.06, -0.15)
    ctx.rotate(0.25 + run * 0.9 + (up ? 0.5 : 0) + Math.sin(s.gait * 2) * 0.16 * run)
    ctx.fillStyle = patchColor
    ctx.beginPath()
    ctx.moveTo(-0.06, -0.03)
    ctx.bezierCurveTo(-0.17, 0.08, -0.14, 0.31, -0.03, 0.29)
    ctx.bezierCurveTo(0.08, 0.27, 0.1, 0.06, 0.07, -0.02)
    ctx.quadraticCurveTo(0, -0.07, -0.06, -0.03)
    ctx.fill()
    ctx.restore()
    ctx.restore()
  }

  const throwIt = (vx: number, vy: number) => {
    s.vx = clamp(vx, -1500, 1500)
    s.vy = clamp(vy, -1300, 1300)
    s.mode = 'fly'
    s.react = 0.12
    s.home = s.x
  }

  const draw = ({ ctx, canvas, w, h, dt, pointer, reduced }: Frame) => {
    if (w < 20 || h < 20) return false // hidden for now: keep everything where it is
    const ground = h - 5
    const floor = ground - R
    const mouth = () => [s.dx + s.face * size * 0.4, ground + s.dy - size * 0.66] as const
    ctx.clearRect(0, 0, w, h)
    if (!s.w) {
      s.dx = w * 0.5 + size * 0.5
      s.x = s.dx - size * 0.95
      s.y = floor
      s.home = s.x
    }
    if (h !== s.h && s.mode === 'rest') s.y = floor
    s.w = w
    s.h = h
    const now = performance.now()
    if (now - s.scanned > 150) {
      s.scanned = now
      try {
        const c = canvas.getBoundingClientRect()
        s.box = [...hostRef.current!.querySelectorAll(surfaces)].slice(0, 30).map((el) => {
          const r = el.getBoundingClientRect()
          return new DOMRect(r.x - c.x, r.y - c.y, r.width, r.height)
        })
      } catch {
        s.box = [] // not a valid selector: it only bounces off the edges
      }
    }

    if (s.mode === 'held') {
      s.spin += (pointer.x - s.x) / R / 2
      s.x = clamp(pointer.x, R, w - R)
      s.y = clamp(pointer.y, R, floor)
      if (!pointer.down) throwIt(pointer.vx * 0.95, pointer.vy * 0.95)
    } else if (s.toss) {
      s.x = clamp(s.px, R, w - R)
      s.y = clamp(s.py, R, floor)
      const v = Math.hypot(pointer.vx, pointer.vy)
      throwIt(v > 90 ? pointer.vx : (s.x > s.dx ? 1 : -1) * 330, v > 90 ? pointer.vy : -520)
    }
    s.toss = false
    s.dx = clamp(s.dx, size * 0.5, w - size * 0.5)

    if (reduced) {
      // no chase: the ball is simply handed back
      if (s.mode === 'fly') {
        s.x = clamp(s.dx + s.face * size * 0.95, R, w - R)
        s.y = floor
        s.mode = 'rest'
        onFetch?.(++s.count)
      }
    } else {
      if (s.mode === 'fly') {
        const n = Math.max(1, Math.ceil((Math.hypot(s.vx, s.vy) * dt) / 6))
        const q = dt / n
        for (let k = 0; k < n && q; k++) {
          s.vy += GRAVITY * q
          s.x += s.vx * q
          s.y += s.vy * q
          s.spin += (s.vx * q) / R
          if (s.x < R || s.x > w - R) {
            s.x = clamp(s.x, R, w - R)
            s.vx *= -bounce
          }
          if (s.y < R) {
            s.y = R
            s.vy = Math.abs(s.vy) * bounce
          }
          if (s.y > floor) {
            s.y = floor
            s.vy = s.vy > 70 ? -s.vy * bounce : 0
            s.vx *= 0.93
          }
          for (const b of s.box) {
            const nx = clamp(s.x, b.left, b.right)
            const ny = clamp(s.y, b.top, b.bottom)
            let ex = s.x - nx
            let ey = s.y - ny
            let e = Math.hypot(ex, ey)
            if (e >= R) continue
            if (!e) {
              // thrown from inside a card: it leaves by the top
              s.y -= Math.min(6, s.y - b.top + R)
              continue
            }
            ex /= e
            ey /= e
            s.x = nx + ex * R
            s.y = ny + ey * R
            const into = s.vx * ex + s.vy * ey
            if (into < 0) {
              const k = into < -70 ? 1 + bounce : 1
              s.vx -= into * ex * k
              s.vy -= into * ey * k
            }
            // never let it settle up there: it rolls to the nearer end
            if (ey < -0.9 && Math.abs(s.vx) < 130) s.vx += (s.x < b.left + b.width / 2 ? -1 : 1) * 700 * q
          }
        }
      }

      /* the dog */
      s.react -= dt
      let goal = s.dx
      let fast = speed
      if (s.mode === 'fly' && s.react < 0) {
        goal = s.x + clamp(s.vx * 0.12, -80, 80)
        const [mx, my] = mouth()
        const near = Math.hypot(s.x - mx, s.y - my)
        const under = Math.abs(s.x - s.dx) < size * 0.8
        // jump for it, or scoop it off the ground
        if (!s.dy && under && s.y < ground - size * 0.9 && s.y > ground - size * 2.9 && s.vy > -120) s.dvy = -Math.sqrt(2 * 1700 * Math.max(20, ground - size * 0.62 - s.y))
        if (near < size * 0.42 || (!s.dy && under && Math.abs(s.x - mx) < size * 0.4 && s.y > ground - size * 0.75)) s.mode = 'mouth'
      } else if (s.mode === 'mouth') {
        // bring it back to where it was thrown from
        const to = clamp(s.home, size, w - size)
        const side = Math.sign(s.dx - to) || 1
        goal = to + side * size * 0.5
        if (Math.abs(goal - s.dx) < 8 && !s.dy) {
          s.mode = 'rest'
          s.face = -side
          s.x = clamp(s.dx + s.face * size * 0.62, R, w - R)
          s.y = floor - size * 0.3
          s.vx = s.face * 60
          s.vy = -90
          onFetch?.(++s.count)
        }
      }
      if (s.mode === 'rest') {
        // dropped at your feet
        if (s.y < floor || s.vy < 0) {
          s.vy += GRAVITY * dt
          s.y += s.vy * dt
          if (s.y > floor) {
            s.y = floor
            s.vy = s.vy > 90 ? -s.vy * 0.45 : 0
          }
        }
        s.vx *= Math.exp(-3.5 * dt)
        s.x = clamp(s.x + s.vx * dt, R, w - R)
        s.spin += (s.vx * dt) / R
      }
      const d = goal - s.dx
      const want = Math.abs(d) < 5 ? 0 : clamp(d * 9, -fast, fast)
      s.dv += (want - s.dv) * (1 - Math.exp(-dt * 9))
      if (Math.abs(s.dv) < 6 && !want) s.dv = 0
      s.dx += s.dv * dt
      s.gait = s.dv ? s.gait + (Math.abs(s.dv) * dt * 7) / size + dt * 4 : 0
      const eyes = s.mode === 'held' ? s.x : s.mode === 'mouth' ? s.dx + d : s.x
      if (Math.abs(eyes - s.dx) > size * 0.3 && s.mode !== 'rest') s.face = Math.sign(eyes - s.dx)
      if (s.dy || s.dvy) {
        s.dvy += 1700 * dt
        s.dy = Math.min(0, s.dy + s.dvy * dt)
        if (!s.dy) s.dvy = 0
      } else if (s.mode === 'held' && now % 900 < 20) s.dvy = -190 // an impatient hop
      s.sit = clamp(s.sit + (s.mode === 'rest' && !s.dv ? 5 : -9) * dt, 0, 1)
    }

    const excited = s.mode !== 'rest' || s.vy !== 0 || Math.abs(s.vx) > 4 || s.dv !== 0
    const over = pointer.inside && Math.hypot(pointer.x - s.x, pointer.y - s.y) < R + 40
    if (excited || over) s.wag += dt * 22
    if (s.mode === 'mouth') {
      const [mx, my] = mouth()
      s.x = mx
      s.y = my
    }
    const tx = s.mode === 'mouth' ? 0 : Math.atan2(s.y - (ground - size * 0.76), Math.abs(s.x - s.dx) + size * 0.2)
    drawDog(ctx, ground, clamp(tx, -0.6, s.mode === 'rest' ? 0.3 : 0.45), excited || over || !s.count)
    if (s.mode !== 'mouth') {
      ctx.fillStyle = 'rgba(0,0,0,.25)'
      ctx.beginPath()
      ctx.ellipse(s.x, ground, R * clamp(1 - (floor - s.y) / 400, 0.3, 1), R * 0.2, 0, 0, TAU)
      ctx.fill()
    }
    drawBall(ctx, s.x, s.y)
    return !reduced && (excited || over || (s.sit > 0 && s.sit < 1))
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)

  useEffect(() => {
    const host = hostRef.current
    if (!host || !enabled) return
    let took = false
    const at = (e: { clientX: number; clientY: number }) => {
      const r = ref.current!.getBoundingClientRect()
      return [e.clientX - r.left, e.clientY - r.top]
    }
    const hit = (e: { clientX: number; clientY: number }) => {
      const [x, y] = at(e)
      return Math.hypot(x - s.x, y - s.y) < R + 13
    }
    // only a press on the ball is ours; anywhere else the page scrolls and clicks as usual
    const press = (e: MouseEvent | TouchEvent) => {
      if ('button' in e && e.button) return
      const p = 'touches' in e ? e.touches[0] : e
      took = hit(p)
      // a double-click throws; it should not also select a word
      if (!took && !(e.detail > 1 && !(e.target as Element).closest('a,button,input,textarea,select,label'))) return
      if (!took) return e.preventDefault()
      e.preventDefault()
      s.mode = 'held'
      wake()
    }
    const click = (e: MouseEvent) => {
      if (took && e.detail) {
        e.preventDefault()
        e.stopPropagation()
      }
      took = false
    }
    const toss = (e: MouseEvent) => {
      if ((e.target as Element).closest('a,button,input,textarea,select,label') || s.mode === 'held' || hit(e)) return
      ;[s.px, s.py] = at(e)
      s.toss = true
      wake()
    }
    const hover = (e: PointerEvent) => {
      host.style.cursor = s.mode === 'held' ? 'grabbing' : hit(e) ? 'grab' : ''
    }
    host.addEventListener('touchstart', press, { passive: false })
    host.addEventListener('mousedown', press)
    host.addEventListener('click', click, true)
    host.addEventListener('dblclick', toss)
    host.addEventListener('pointermove', hover)
    return () => {
      host.removeEventListener('touchstart', press)
      host.removeEventListener('mousedown', press)
      host.removeEventListener('click', click, true)
      host.removeEventListener('dblclick', toss)
      host.removeEventListener('pointermove', hover)
      host.style.cursor = ''
      if (s.mode === 'held') s.mode = 'fly'
    }
  }, [enabled, R])

  return (
    <AnticHost canvasRef={ref} hostRef={hostRef} className={className} style={style}>
      {children}
    </AnticHost>
  )
}
