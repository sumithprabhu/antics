import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, TAU, clamp, pick, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'

export interface CatherineWheelSpinProps extends AnticProps {
  /** The element the wheel is nailed to. Sparks bounce off its edges. */
  children: ReactNode
  /** Which corner it is nailed to. */
  corner?: 'top-left' | 'top-right'
  /** Wheel diameter in px. Default 74. */
  size?: number
  /** Spark colours. */
  colors?: string[]
  /** The two colours of the paper coil. */
  paperColors?: string[]
  /** Seconds a hard spin takes to wind down. Default 5. */
  windDown?: number
  /** How many sparks fly, 1 is normal. */
  sparks?: number
  /** Change this value to spin it from code. */
  trigger?: unknown
  /** Called when the wheel comes to rest. */
  onStop?: () => void
  className?: string
  style?: CSSProperties
}

interface Spark {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  full: number
  color: string
}

const REACH = 150 // canvas reach on every side
const MAX_SPARKS = 460
const TOP_SPEED = 34 // rad/s
const JETS = 4
/** The same colour, see-through. Plain `transparent` would fade through grey. */
const clear = (c: string) => (/^#[\da-f]{6}$/i.test(c) ? c + '00' : 'transparent')
const { cos, sin, min, max, abs, PI } = Math

/**
 * A paper Catherine wheel nailed to the corner of whatever you wrap. Flick or
 * drag it round: it catches light and whirls, throwing sparks that bounce off
 * the element, until it winds down.
 */
export function CatherineWheelSpin({
  children,
  corner = 'top-right',
  size = 74,
  colors = ['#ffd166', '#ff7a3d', '#fff4cf', '#ff4f79'],
  paperColors = ['#e4354b', '#f7e9c8'],
  windDown = 5,
  sparks = 1,
  trigger,
  onStop,
  className,
  style,
  ...schedule
}: CatherineWheelSpinProps) {
  const enabled = useEnabled(schedule)
  const s = useRef({
    a: 0.3,
    /** Turning speed, rad/s. */
    v: 0,
    held: false,
    /** Pointer angle round the nail last frame. */
    grip: 0,
    turned: 0,
    list: [] as Spark[],
    owe: 0,
    cx: 0,
    cy: 0,
    cursor: '',
    last: trigger,
  }).current
  const R = size / 2
  const tint = colors.length ? colors : ['#ffd166']
  const over = (x: number, y: number) => Math.hypot(x - s.cx, y - s.cy) < R + 10

  const draw = ({ ctx, w, h, dt, pointer, reduced }: Frame) => {
    const right = w - REACH
    const bottom = h - REACH
    // the nail sits a little inside the corner, so the wheel overhangs both edges
    s.cx = corner === 'top-right' ? right - 4 : REACH + 4
    s.cy = REACH + 4
    const { cx, cy, list } = s
    ctx.clearRect(0, 0, w, h)

    const want = s.held ? 'grabbing' : pointer.inside && over(pointer.x, pointer.y) ? 'grab' : ''
    if (want !== s.cursor) document.documentElement.style.cursor = s.cursor = want

    const was = abs(s.v)
    if (s.held) {
      // the rim follows the hand exactly, and remembers how fast it was going
      const g = Math.atan2(pointer.y - cy, pointer.x - cx)
      let d = g - s.grip
      d -= Math.round(d / TAU) * TAU
      if (Math.hypot(pointer.x - cx, pointer.y - cy) < 6) d = 0
      s.grip = g
      s.a += d
      s.turned += abs(d)
      if (dt) s.v += (clamp(d / dt, -TOP_SPEED, TOP_SPEED) - s.v) * 0.45
      if (!pointer.down) {
        s.held = false
        // a tap, or a flick straight across, still gives it a good kick
        const push = Math.hypot(pointer.vx, pointer.vy)
        if (s.turned < 0.15) s.v = 24
        else if (push > 200) s.v = (Math.sign(s.v) || 1) * max(abs(s.v), min(TOP_SPEED, 10 + push / 60))
      }
    } else {
      s.v *= Math.exp((-3 / max(0.5, windDown)) * dt)
      s.v -= Math.sign(s.v) * min(abs(s.v), 1.1 * dt)
      s.a += s.v * dt
      if (was && !s.v) onStop?.()
    }
    if (reduced) {
      s.v = 0
      list.length = 0
    }
    const speed = abs(s.v)
    const heat = clamp((speed - 3) / 16, 0, 1)
    const dir = Math.sign(s.v) || 1

    /* a pool of light round the wheel */
    if (heat) {
      const g = ctx.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 2.5)
      g.addColorStop(0, tint[0])
      g.addColorStop(1, clear(tint[0]))
      ctx.globalAlpha = heat * 0.42
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(cx, cy, R * 2.5, 0, TAU)
      ctx.fill()
      ctx.globalAlpha = 1
    }

    /* sparks thrown back off the rim at a tangent */
    s.owe += heat * sparks * 420 * dt
    for (; s.owe >= 1; s.owe--) {
      if (list.length >= MAX_SPARKS) continue
      const a = s.a + ((Math.random() * JETS) | 0) * (TAU / JETS) - dir * rand(0, speed * dt)
      const v = rand(120, 230) + speed * 6
      const out = a - dir * (PI / 2 - rand(0.1, 0.55))
      const life = rand(0.35, 1.1)
      list.push({ x: cx + cos(a) * R, y: cy + sin(a) * R, vx: cos(out) * v, vy: sin(out) * v, life, full: life, color: pick(tint) })
    }
    ctx.globalCompositeOperation = 'lighter'
    ctx.lineCap = 'round'
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i]
      p.life -= dt
      if (p.life <= 0) {
        list[i] = list[list.length - 1]
        list.pop()
        continue
      }
      const ox = p.x
      const oy = p.y
      p.vy += 520 * dt
      p.vx *= 1 - 0.9 * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      if (p.x > REACH && p.x < right && p.y > REACH && p.y < bottom) {
        // it hit the element: bounce off the edge it came in through
        if (oy <= REACH) {
          p.y = REACH
          p.vy *= -0.5
        } else if (ox <= REACH || ox >= right) {
          p.x = ox
          p.vx *= -0.5
        }
      }
      const k = p.life / p.full
      const edge = clamp(min(p.x, w - p.x, p.y, h - p.y) / 24, 0, 1)
      ctx.strokeStyle = p.color
      ctx.beginPath()
      ctx.moveTo(p.x, p.y)
      ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035)
      ctx.globalAlpha = k * 0.25 * edge
      ctx.lineWidth = 7
      ctx.stroke()
      ctx.globalAlpha = min(1, k * 2) * edge
      ctx.lineWidth = 2.3
      ctx.stroke()
    }
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = 1

    wheel(ctx, cx, cy, R, s.a, paperColors)

    /* flames at the jets, smeared into a ring of fire as it speeds up */
    if (heat) {
      ctx.globalCompositeOperation = 'lighter'
      for (let j = 0; j < JETS; j++) {
        const a = s.a + (j * TAU) / JETS
        const smear = min(TAU / JETS, 0.15 + speed * 0.045)
        for (let n = 0; n < 3; n++) {
          ctx.beginPath()
          ctx.arc(cx, cy, R + 2, a - dir * smear * (1 - n * 0.3), a, dir < 0)
          ctx.strokeStyle = n === 2 ? '#fff' : tint[n % tint.length]
          ctx.globalAlpha = heat * (0.3 + n * 0.3)
          ctx.lineWidth = 11 - n * 4
          ctx.stroke()
        }
      }
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = 1
    }
    return !reduced && (s.held || speed > 0 || list.length > 0)
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)

  useEffect(() => {
    if (s.last === trigger) return
    s.last = trigger
    s.v = 30
    wake()
  }, [trigger])

  // Take hold of the wheel, and only then keep the press from selecting text or scrolling.
  useEffect(() => {
    if (!enabled) return
    const grab = (e: MouseEvent | TouchEvent) => {
      if ('button' in e && e.button) return
      const p = 'touches' in e ? e.touches[0] : e
      const r = ref.current?.getBoundingClientRect()
      if (!r) return
      const x = p.clientX - r.left
      const y = p.clientY - r.top
      if (!over(x, y)) return
      e.preventDefault()
      s.held = true
      s.turned = s.v = 0
      s.grip = Math.atan2(y - s.cy, x - s.cx)
      wake()
    }
    window.addEventListener('mousedown', grab)
    window.addEventListener('touchstart', grab, { passive: false })
    return () => {
      window.removeEventListener('mousedown', grab)
      window.removeEventListener('touchstart', grab)
      s.held = false
      s.v = s.list.length = 0
      if (s.cursor) document.documentElement.style.cursor = s.cursor = ''
    }
  }, [enabled])

  return (
    <AnticHost canvasRef={ref} bleed={REACH} className={className} style={style}>
      {children}
    </AnticHost>
  )
}

/** The wheel: a striped paper coil, four rocket jets on the rim and a nail through the middle. */
function wheel(ctx: CanvasRenderingContext2D, cx: number, cy: number, R: number, a: number, paper: string[]) {
  const [one = '#e4354b', two = one] = paper
  ctx.save()
  ctx.translate(cx, cy)
  ctx.shadowColor = 'rgba(0,0,0,.5)'
  ctx.shadowBlur = 8
  ctx.shadowOffsetY = 4
  ctx.fillStyle = '#6b4327'
  ctx.beginPath()
  ctx.arc(0, 0, R * 0.9, 0, TAU)
  ctx.fill()
  ctx.shadowColor = 'transparent'
  ctx.rotate(a)
  /* jets: stubby tubes lying along the rim */
  for (let j = 0; j < JETS; j++) {
    ctx.save()
    ctx.rotate((j * TAU) / JETS)
    ctx.fillStyle = two
    ctx.beginPath()
    ctx.roundRect(R * 0.78, -R * 0.42, R * 0.26, R * 0.46, 2.5)
    ctx.fill()
    ctx.fillStyle = one
    ctx.fillRect(R * 0.78, -R * 0.3, R * 0.26, R * 0.1)
    ctx.fillRect(R * 0.78, -R * 0.12, R * 0.26, R * 0.1)
    ctx.fillStyle = '#2a2320'
    ctx.fillRect(R * 0.82, R * 0.02, R * 0.18, R * 0.07)
    ctx.restore()
  }
  /* the coil: two paper tubes wound together into a swirl */
  const pitch = R * 0.36
  ctx.lineCap = 'butt'
  for (const [offset, fill] of [
    [0, one],
    [PI, two],
  ] as const) {
    ctx.beginPath()
    for (let i = 0; i <= 90; i++) {
      const k = (i / 90) * 1.85
      const r = R * 0.18 + k * pitch
      ctx.lineTo(cos(k * TAU + offset) * r, sin(k * TAU + offset) * r)
    }
    ctx.lineWidth = pitch * 0.47
    ctx.strokeStyle = fill
    ctx.stroke()
    // a ridge of light makes it round
    ctx.lineWidth = pitch * 0.12
    ctx.strokeStyle = 'rgba(255,255,255,.4)'
    ctx.stroke()
  }
  ctx.rotate(-a)
  const g = ctx.createLinearGradient(-R, -R, R, R)
  g.addColorStop(0, 'rgba(255,255,255,.18)')
  g.addColorStop(1, 'rgba(20,0,20,.42)')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(0, 0, R * 0.92, 0, TAU)
  ctx.fill()
  /* nail */
  const n = ctx.createRadialGradient(-2, -2, 0, 0, 0, R * 0.17)
  n.addColorStop(0, '#fff')
  n.addColorStop(0.5, '#aeb6c4')
  n.addColorStop(1, '#5a6272')
  ctx.fillStyle = n
  ctx.beginPath()
  ctx.arc(0, 0, R * 0.16, 0, TAU)
  ctx.fill()
  ctx.restore()
}
