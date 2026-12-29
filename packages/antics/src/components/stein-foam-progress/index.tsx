import { useEffect, useRef, type CSSProperties } from 'react'
import { AnticHost, TAU, clamp, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'

export interface SteinFoamProgressProps extends AnticProps {
  /** Progress, 0 to 1. */
  value?: number
  /** Width of the glass in px. Default 150. */
  size?: number
  /** Colour of the drink. */
  color?: string
  /** Colour of the foam. */
  foamColor?: string
  /** How tall the head of foam is, 1 is normal. */
  foam?: number
  /** Print the percentage on the glass. Default true. */
  showValue?: boolean
  /** Name read out by screen readers. Default `"Progress"`. */
  label?: string
  /** Called when the glass is full and the foam spills over. */
  onFull?: () => void
  className?: string
  style?: CSSProperties
}

/** A flying bit of foam or drink. */
interface Blob {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  foam: boolean
}

const TOP = 120 // canvas reach
const SIDE = 90
const BELOW = 70
const COLS = 26
const { sin, min, max, abs, hypot } = Math

/**
 * Progress as a glass mug being filled. The head of foam grows with it and
 * spills over the rim at 100 percent. Swipe across the top to blow the foam
 * off, or pick the mug up and shake it.
 */
export function SteinFoamProgress({
  value = 0.6,
  size = 150,
  color = '#f0a51e',
  foamColor = '#fff6e0',
  foam = 1,
  showValue = true,
  label = 'Progress',
  onFull,
  className,
  style,
  ...schedule
}: SteinFoamProgressProps) {
  const enabled = useEnabled(schedule)
  const full = clamp(value, 0, 1)
  const H = size * 1.2
  const s = useRef({
    level: -1,
    head: new Float32Array(COLS).fill(1),
    blobs: [] as Blob[],
    /** Rising bubbles: x and y as shares of the drink. */
    fizz: [] as { x: number; y: number; r: number }[],
    /** Mug offset and speed. */
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    held: false,
    gx: 0,
    gy: 0,
    moved: 0,
    /** Slope of the surface and its speed. */
    slope: 0,
    slopeV: 0,
    spill: 0,
    lively: 3,
    rest: 9,
    qx: -1e4,
    qy: 0,
    done: false,
    cursor: '',
  }).current

  const over = (x: number, y: number) => {
    const mx = x - SIDE - s.x
    const my = y - TOP - s.y
    return mx > -6 && mx < size * 1.36 && my > -8 && my < H + 6
  }
  const fling = (x: number, y: number, vx: number, vy: number, r: number, isFoam = true) => {
    if (s.blobs.length < 90) s.blobs.push({ x, y, vx, vy, r, foam: isFoam })
  }

  const draw = ({ ctx, w, h, dt, t, pointer, reduced }: Frame) => {
    const wall = size * 0.065
    const inW = size - wall * 2
    const base = H - size * 0.13
    const deep = base - H * 0.14 // drink height when full
    if (s.level < 0) s.level = reduced ? full : 0
    const { x: px, y: py } = pointer

    /* fill towards the value */
    const gap = full - s.level
    if (reduced) s.level = full
    else s.level += clamp(gap, -dt * 0.9, dt * (0.16 + abs(gap) * 0.9))
    if (abs(gap) > 0.002) s.lively = 3
    s.lively = max(0, s.lively - dt)
    const isFull = s.level > 0.995
    if (isFull && !s.done) onFull?.()
    s.done = isFull
    s.spill += ((isFull ? 1 : 0) - s.spill) * min(1, dt * (isFull ? 1.1 : 4))
    if (reduced) s.spill = isFull ? 1 : 0

    /* the mug follows the hand, or springs home */
    const hot = s.held || (pointer.inside && over(px, py))
    const want = s.held ? 'grabbing' : hot ? 'grab' : ''
    if (want !== s.cursor) document.documentElement.style.cursor = s.cursor = want
    const ovx = s.vx
    if (s.held) {
      s.moved += abs(pointer.vx) * dt + abs(pointer.vy) * dt
      const tx = clamp(px - s.gx, -SIDE * 0.8, SIDE * 0.5)
      const ty = clamp(py - s.gy, -TOP * 0.45, BELOW * 0.5)
      if (reduced) {
        s.x = tx
        s.y = ty
      } else if (dt) {
        s.vx = ((tx - s.x) * 0.5) / dt
        s.vy = ((ty - s.y) * 0.5) / dt
      }
      if (!pointer.down) {
        s.held = false
        if (s.moved < 6 && !reduced) {
          // a tap: cheers! it hops and the head jumps
          s.vy = -230
          s.slopeV += 7
          for (let i = 0; i < 14; i++) fling(SIDE + rand(0.2, 0.8) * size, TOP + base - s.level * deep - 10, rand(-120, 120), rand(-420, -180), rand(3, 8), i % 3 > 0)
        }
      }
    } else if (reduced) s.x = s.y = 0
    else {
      s.vx += (-s.x * 210 - s.vx * 15) * dt
      s.vy += (-s.y * 210 - s.vy * 15) * dt
    }
    if (!reduced) {
      s.x += s.vx * dt
      s.y += s.vy * dt
      const push = clamp(s.vx - ovx, -500, 500)
      s.slopeV += -s.slope * 95 * dt - push * 0.012
      s.slopeV *= Math.exp(-2.6 * dt)
      s.slope = clamp(s.slope + s.slopeV * dt, -0.5, 0.5)
      // shaking whips it up and throws bits out
      if (abs(push) > 130 && s.level > 0.15) {
        s.lively = 3
        const side = push > 0 ? 0.1 : 0.9
        for (let i = 0; i < 2; i++) fling(SIDE + s.x + side * size, TOP + s.y + base - s.level * deep - 12, -push * rand(0.2, 0.7), rand(-330, -120), rand(2.5, 7), i > 0)
      }
    }

    /* foam height over each column, and the swipe that takes it off */
    const surface = base - s.level * deep
    const tall = size * 0.3 * foam * clamp(s.level * 5, 0, 1) * (0.72 + 0.28 * s.level)
    const colX = (i: number) => wall + ((i + 0.5) / COLS) * inW
    const topAt = (i: number) => surface + (colX(i) - size / 2) * s.slope - tall * s.head[i] * (0.86 + 0.14 * sin(i * 1.9)) * (0.8 + 0.2 * sin(((i + 0.5) / COLS) * Math.PI))
    const dx = px - s.qx
    const dy = py - s.qy
    const pace = s.qx < -1e3 ? 0 : hypot(dx, dy) / (dt || 0.016)
    s.rest += dt
    if (pace > 260 && !s.held && !reduced && tall > 4) {
      for (let i = 0; i < COLS; i++) {
        const cx = colX(i) + SIDE + s.x
        // where the cursor's path crosses this column
        const k = clamp((cx - s.qx) / (dx || 1), 0, 1)
        const y = s.qy + dy * k - TOP - s.y
        if (abs(s.qx + dx * k - cx) > 9 || y < topAt(i) - 14 || y > surface + 12 || s.head[i] < 0.12) continue
        const cut = min(s.head[i], 0.3 + pace / 2600)
        s.head[i] -= cut
        for (let n = 0; n < 2; n++) fling(cx, TOP + s.y + topAt(i) + 4, dx * rand(9, 24) + rand(-60, 60), rand(-260, -40) + dy * 6, rand(3, 5.5) + cut * 7)
        s.rest = 0
      }
    }
    s.qx = pointer.inside ? px : -1e4
    s.qy = py
    let growing = false
    for (let i = 0; i < COLS; i++) {
      const near = ((s.head[i - 1] ?? s.head[i]) + (s.head[i + 1] ?? s.head[i])) / 2
      s.head[i] += (near - s.head[i]) * min(1, dt * 2.5)
      if (s.rest > 0.9 && s.head[i] < 1) s.head[i] = min(1, s.head[i] + dt * 0.3)
      if (reduced) s.head[i] = 1
      if (s.head[i] < 0.995) growing = true
    }

    ctx.clearRect(0, 0, w, h)
    ctx.save()
    ctx.translate(SIDE + s.x, TOP + s.y)
    // tips with the slosh, about its foot
    ctx.translate(size / 2, H)
    ctx.rotate(clamp(s.vx * 0.0004, -0.2, 0.2))
    ctx.translate(-size / 2, -H)
    ctx.lineCap = ctx.lineJoin = 'round'

    /* the pour */
    if (gap > 0.004 && !reduced) {
      const x = size * 0.42
      ctx.strokeStyle = color
      ctx.lineWidth = size * 0.055 + sin(t * 26) * 1.2
      ctx.beginPath()
      ctx.moveTo(x, -TOP)
      ctx.lineTo(x + sin(t * 9) * 1.5, surface)
      ctx.stroke()
      ctx.strokeStyle = 'rgba(255,255,255,.45)'
      ctx.lineWidth = 2
      ctx.stroke()
    }

    /* handle, behind the glass */
    const handle = () => {
      ctx.beginPath()
      ctx.moveTo(size - 2, H * 0.24)
      ctx.bezierCurveTo(size * 1.42, H * 0.17, size * 1.42, H * 0.8, size - 2, H * 0.72)
    }
    for (const [width, tint] of [
      [size * 0.13, 'rgba(205,225,250,.34)'],
      [size * 0.05, 'rgba(255,255,255,.3)'],
      [1.4, 'rgba(255,255,255,.75)'],
    ] as const) {
      handle()
      ctx.lineWidth = width
      ctx.strokeStyle = tint
      ctx.stroke()
    }

    const glass = () => {
      ctx.beginPath()
      ctx.roundRect(0, 0, size, H, [size * 0.05, size * 0.05, size * 0.13, size * 0.13])
    }
    glass()
    ctx.fillStyle = 'rgba(190,212,240,.17)'
    ctx.fill()

    /* the drink */
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(wall, -TOP, inW, TOP + base, [0, 0, size * 0.09, size * 0.09])
    ctx.clip()
    const lift = s.slope * (inW / 2)
    ctx.beginPath()
    ctx.moveTo(wall, surface - lift)
    ctx.quadraticCurveTo(size / 2, surface + sin(t * 7) * s.slopeV * 1.2, size - wall, surface + lift)
    ctx.lineTo(size, H)
    ctx.lineTo(0, H)
    ctx.fillStyle = color
    if (s.level > 0.003) ctx.fill()
    const depth = ctx.createLinearGradient(0, surface, 0, base)
    depth.addColorStop(0, 'rgba(255,240,170,.4)')
    depth.addColorStop(0.35, 'rgba(255,255,255,0)')
    depth.addColorStop(1, 'rgba(110,30,0,.42)')
    ctx.fillStyle = depth
    if (s.level > 0.003) ctx.fill()
    /* fizz, only while something has just happened */
    if (s.lively > 0 && !reduced && s.fizz.length < 34 && Math.random() < dt * 26) s.fizz.push({ x: rand(0.06, 0.94), y: 1, r: rand(1, 3.2) })
    ctx.strokeStyle = 'rgba(255,255,255,.75)'
    ctx.lineWidth = 1.1
    for (let i = s.fizz.length - 1; i >= 0; i--) {
      const b = s.fizz[i]
      b.y -= (dt * (0.25 + b.r * 0.16)) / max(0.2, s.level)
      if (b.y < 0 || reduced) {
        s.fizz.splice(i, 1)
        continue
      }
      ctx.beginPath()
      ctx.arc(wall + b.x * inW + sin(b.y * 14 + b.r * 9) * 2, surface + b.y * (base - surface), b.r, 0, TAU)
      ctx.stroke()
    }
    ctx.restore()

    /* flutes in the glass, base, rim light */
    for (let i = 0; i < 4; i++) {
      const x = size * (0.13 + i * 0.195)
      ctx.beginPath()
      ctx.roundRect(x, H * 0.2, size * 0.155, H * 0.62, size * 0.077)
      const g = ctx.createLinearGradient(x, 0, x + size * 0.155, 0)
      g.addColorStop(0, 'rgba(255,255,255,.32)')
      g.addColorStop(0.35, 'rgba(255,255,255,.03)')
      g.addColorStop(1, 'rgba(60,20,0,.2)')
      ctx.fillStyle = g
      ctx.fill()
    }
    ctx.fillStyle = 'rgba(225,238,255,.2)'
    ctx.fillRect(size * 0.08, base + 3, size * 0.84, 2.5)

    /* the head: a mound of bubbles, bulging over the rim when it stands proud */
    if (tall > 1) {
      ctx.save()
      const proud = clamp((-surface + tall) / (tall + 1), 0, 1)
      const bulge = 1 + 0.075 * proud
      ctx.translate(size / 2, 0)
      ctx.scale(bulge, 1)
      ctx.translate(-size / 2, 0)
      const mound = () => {
        ctx.beginPath()
        ctx.moveTo(wall * 0.7, surface - lift + 5)
        for (let i = 0; i < COLS; i++) {
          const r = (inW / COLS) * (0.95 + 0.4 * sin(i * 2.7))
          const y = min(topAt(i) + r, surface + 2)
          ctx.arc(colX(i), y, r, Math.PI, TAU)
        }
        ctx.lineTo(size - wall * 0.7, surface + lift + 5)
        for (let i = COLS; i >= 0; i -= 2) ctx.lineTo(wall + (i / COLS) * inW, surface + (i / COLS - 0.5) * 2 * lift + 4 + 3 * sin(i * 1.7))
        ctx.closePath()
      }
      mound()
      ctx.fillStyle = foamColor
      ctx.fill()
      ctx.clip()
      const g = ctx.createLinearGradient(0, surface - tall, 0, surface + 6)
      g.addColorStop(0, 'rgba(255,255,255,.7)')
      g.addColorStop(0.5, 'rgba(255,255,255,0)')
      g.addColorStop(1, 'rgba(190,120,30,.45)')
      ctx.fillStyle = g
      ctx.fillRect(0, surface - tall * 1.6, size, tall * 1.6 + size * 0.2)
      ctx.strokeStyle = 'rgba(150,100,40,.17)'
      ctx.lineWidth = 1
      for (let i = 0; i < 40; i++) {
        ctx.beginPath()
        ctx.arc(wall + ((i * 0.618) % 1) * inW, surface - tall * ((i * 0.377) % 1), 2 + (i % 5), 0, TAU)
        ctx.stroke()
      }
      ctx.restore()
    }
    /* spilling: tongues of foam down the outside */
    if (s.spill > 0.01) {
      ctx.fillStyle = foamColor
      for (let i = 0; i < 6; i++) {
        const x = size * (0.03 + i * 0.188)
        const r = size * (0.045 + 0.018 * abs(sin(i * 3.1)))
        const len = H * (0.14 + 0.36 * abs(sin(i * 2.3 + 0.7))) * s.spill
        ctx.beginPath()
        ctx.moveTo(x - r * 2.2, -4)
        ctx.quadraticCurveTo(x - r * 0.9, 2, x - r * 0.75, len * 0.5)
        ctx.lineTo(x - r, len)
        ctx.arc(x, len, r, Math.PI, 0, true)
        ctx.lineTo(x + r * 0.75, len * 0.5)
        ctx.quadraticCurveTo(x + r * 0.9, 2, x + r * 2.2, -4)
        ctx.fill()
      }
      ctx.fillStyle = 'rgba(255,255,255,.7)'
      for (let i = 0; i < 6; i++) {
        ctx.beginPath()
        ctx.arc(size * (0.02 + i * 0.188), H * (0.14 + 0.36 * abs(sin(i * 2.3 + 0.7))) * s.spill, size * 0.014, 0, TAU)
        ctx.fill()
      }
    }

    glass()
    ctx.strokeStyle = 'rgba(235,244,255,.62)'
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.fillStyle = 'rgba(255,255,255,.55)'
    ctx.beginPath()
    ctx.roundRect(size * 0.055, H * 0.13, size * 0.028, H * 0.6, 9)
    ctx.fill()
    if (showValue) {
      ctx.font = `800 ${size * 0.2}px system-ui,sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.lineWidth = size * 0.03
      ctx.strokeStyle = 'rgba(60,25,0,.5)'
      const text = `${Math.round(s.level * 100)}%`
      ctx.strokeText(text, size / 2, H * 0.6)
      ctx.fillStyle = '#fff'
      ctx.fillText(text, size / 2, H * 0.6)
    }
    ctx.restore()

    for (let i = s.blobs.length - 1; i >= 0; i--) {
      const b = s.blobs[i]
      b.vy += 900 * dt
      b.vx *= 1 - 1.2 * dt
      b.x += b.vx * dt
      b.y += b.vy * dt
      // melts away before it reaches the edge of the canvas; over the top it may still come back
      const room = min(h - b.y, b.x, w - b.x) - b.r * 1.7
      if (room < 0 || reduced) {
        s.blobs.splice(i, 1)
        continue
      }
      const k = clamp(min(room, b.y - b.r * 1.7) / 55, 0, 1)
      ctx.globalAlpha = min(1, k * 1.6)
      const size = b.r * (0.25 + 0.75 * k)
      ctx.fillStyle = b.foam ? foamColor : color
      ctx.beginPath()
      for (const [ox, oy, r] of b.foam ? BLOB : DROP) ctx.arc(b.x + ox * size, b.y + oy * size, size * r, 0, TAU)
      ctx.fill()
      ctx.globalAlpha = 1
    }

    return !reduced && (s.held || growing || s.lively > 0 || s.fizz.length + s.blobs.length > 0 || abs(s.slope) + abs(s.slopeV) > 0.004 || abs(s.x) + abs(s.y) + abs(s.vx) + abs(s.vy) > 0.3 || abs(s.spill - (isFull ? 1 : 0)) > 0.01)
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)

  // Pick the mug up; only then is the press kept from selecting text or scrolling.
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
      s.moved = 0
      s.gx = x - s.x
      s.gy = y - s.y
      wake()
    }
    window.addEventListener('mousedown', grab)
    window.addEventListener('touchstart', grab, { passive: false })
    return () => {
      window.removeEventListener('mousedown', grab)
      window.removeEventListener('touchstart', grab)
      s.held = false
      if (s.cursor) document.documentElement.style.cursor = s.cursor = ''
    }
  }, [enabled, size])

  return (
    <AnticHost canvasRef={ref} bleed={[TOP, SIDE, BELOW, SIDE]} className={className} style={{ width: size * 1.32, height: H, ...style }}>
      <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(full * 100)} style={{ width: '100%', height: '100%' }} />
    </AnticHost>
  )
}

const BLOB = [
  [0, 0, 1],
  [-0.8, 0.2, 0.7],
  [0.7, 0.35, 0.65],
  [0.2, -0.7, 0.6],
]
const DROP = [[0, 0, 0.6]]
