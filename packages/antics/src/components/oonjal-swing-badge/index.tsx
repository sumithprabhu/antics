import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, TAU, clamp, lerp, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'
import { hiddenText } from '../../core/canvas-text'
import { isCovered } from '../../core/press'

export interface OonjalSwingBadgeProps extends AnticProps {
  /** The element the swing hangs under, such as a navbar or card. */
  children: ReactNode
  /** Text of the badge seated on the swing. Default "new". */
  label?: string
  /** Where along the bottom edge it hangs, 0 (left) to 1 (right). Default 0.8. */
  at?: number
  /** Rope length in px. Default 64. */
  length?: number
  /** Colour of the wooden plank. */
  plankColor?: string
  /** Colour of the ropes. */
  ropeColor?: string
  /** Flower colours for the garlands, used in turn. */
  flowerColors?: string[]
  /** Badge fill. Default marigold. */
  badgeColor?: string
  /** Badge text colour. */
  badgeTextColor?: string
  className?: string
  style?: CSSProperties
}

interface Petal {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  c: number
}

const SIDE = 90 // canvas reach to each side of the element
const DROP = 44 // and below the plank
const MAX_PETALS = 14
const MAX_SWING = 1.15 // radians
const FLOWERS = ['#ff9f1c', '#ffd23f', '#fff4e0']

/** Distance from point p to the stretch a-b the cursor covered since the last frame. */
function distSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax
  const dy = by - ay
  const k = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1)
  return Math.hypot(px - ax - dx * k, py - ay - dy * k)
}

/**
 * A flower-decked plank swing hanging under whatever you wrap, with a badge
 * sitting on it. Push it with the cursor or drag and let go: it swings like a
 * real pendulum until it settles.
 */
export function OonjalSwingBadge({
  children,
  label = 'new',
  at = 0.8,
  length = 64,
  plankColor = '#8b5a2b',
  ropeColor = '#c9a46a',
  flowerColors = FLOWERS,
  badgeColor = '#ffb627',
  badgeTextColor = '#231503',
  className,
  style,
  ...schedule
}: OonjalSwingBadgeProps) {
  const enabled = useEnabled(schedule)
  const s = useRef({
    th: 0.55, // starts mid-swing, so it is already moving when it appears
    om: 0,
    grab: false,
    press: false,
    /** Cursor position last frame, so a fast sweep cannot jump over the seat. */
    qx: -1e4,
    qy: 0,
    cool: 0,
    petals: [] as Petal[],
    text: '',
    tw: 0,
    // seat position in canvas px, for hit tests
    sx: -1e4,
    sy: 0,
  }).current

  const draw = ({ ctx, w, h, dt, pointer, reduced }: Frame) => {
    const span = w - SIDE * 2
    if (span <= 0) return false
    const L = length
    const y0 = h - L - DROP // the bottom edge of the element
    const px = SIDE + clamp(span * at, Math.min(30, span / 2), Math.max(span - 30, span / 2))
    const nf = flowerColors.length
    ctx.clearRect(0, 0, w, h)

    if (reduced) {
      s.th = s.om = 0
    } else {
      const qx = s.qx < -1e3 ? pointer.x : s.qx
      const qy = s.qx < -1e3 ? pointer.y : s.qy
      s.qx = pointer.x
      s.qy = pointer.y
      const near = distSeg(s.sx, s.sy, qx, qy, pointer.x, pointer.y) < 30
      if (s.press) s.grab = true
      if (!pointer.down) s.grab = false
      s.press = false
      s.cool -= dt
      let push = 0
      if (s.grab) {
        // the seat follows the hand; its speed is kept for the release
        const want = clamp(Math.atan2(pointer.x - px, Math.max(8, pointer.y - y0)), -MAX_SWING, MAX_SWING)
        const next = lerp(s.th, want, Math.min(1, dt * 18))
        s.om = clamp(lerp(s.om, (next - s.th) / Math.max(dt, 0.004), 0.35), -6, 6)
        s.th = next
      } else {
        if (near) {
          // a passing hand carries the seat along with it
          push = clamp((pointer.vx * Math.cos(s.th) - pointer.vy * Math.sin(s.th)) / L, -5, 5)
          s.om += (push - s.om) * Math.min(1, dt * 9 + Math.hypot(pointer.x - qx, pointer.y - qy) * 0.008)
        }
        s.om += (-15 * Math.sin(s.th) - 0.5 * s.om) * dt
        s.th += s.om * dt
        if (Math.abs(s.th) > MAX_SWING) {
          s.th = s.th < 0 ? -MAX_SWING : MAX_SWING
          s.om *= -0.3
        }
        if (Math.abs(push) < 0.01 && Math.abs(s.th) < 0.003 && Math.abs(s.om) < 0.01) s.th = s.om = 0
      }
      // a hard shove shakes a few petals loose
      if (Math.abs(push) > 2.5 && s.cool <= 0) {
        s.cool = 0.45
        for (let i = 0; i < 4 && s.petals.length < MAX_PETALS; i++) {
          s.petals.push({ x: s.sx + rand(-24, 24), y: s.sy + rand(-2, 8), vx: push * 14 + rand(-25, 25), vy: rand(-30, 10), life: 1, c: i })
        }
      }
    }

    const th = s.th
    const cx = px + Math.sin(th) * L
    const cy = y0 + Math.cos(th) * L
    s.sx = cx
    s.sy = cy - 8
    const tilt = th * 0.22
    const bend = clamp(-s.om * 4, -10, 10) // ropes trail a little behind the motion
    const beads = Math.max(2, Math.floor(L / 8))

    /* two garlanded ropes */
    for (let side = -1; side <= 1; side += 2) {
      const ax = px + side * 20
      const bx = cx + side * 24 * Math.cos(tilt)
      const by = cy - side * 24 * Math.sin(tilt)
      const mx = (ax + bx) / 2 + bend
      const my = (y0 + by) / 2
      ctx.strokeStyle = ctx.fillStyle = ropeColor
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(ax, y0)
      ctx.quadraticCurveTo(mx, my, bx, by)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(ax, y0 + 1, 2.4, 0, TAU)
      ctx.fill()
      for (let j = 1; j < beads; j++) {
        const u = j / beads
        const v = 1 - u
        ctx.fillStyle = flowerColors[(j + (side > 0 ? 1 : 0)) % nf]
        ctx.beginPath()
        ctx.arc(v * v * ax + 2 * u * v * mx + u * u * bx, v * v * y0 + 2 * u * v * my + u * u * by, 2.7, 0, TAU)
        ctx.fill()
      }
    }

    /* plank, its flowers and tassels, and the badge sitting on it */
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(-tilt)
    ctx.strokeStyle = ropeColor
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(-25, 3)
    ctx.lineTo(-25 + bend * 0.3, 15)
    ctx.moveTo(25, 3)
    ctx.lineTo(25 + bend * 0.3, 15)
    ctx.stroke()
    ctx.fillStyle = plankColor
    ctx.beginPath()
    ctx.roundRect(-29, -3, 58, 7, 3)
    ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,.22)'
    ctx.fillRect(-26, -3, 52, 1.5)
    for (let j = -3; j <= 3; j++) {
      const end = j === -3 || j === 3
      ctx.fillStyle = flowerColors[(j + 3) % nf]
      ctx.beginPath()
      ctx.arc(end ? j * 8.33 + bend * 0.3 : j * 7, end ? 16 : 5.5, end ? 3 : 3.3, 0, TAU)
      ctx.fill()
    }
    ctx.rotate(clamp(s.om * 0.05, -0.25, 0.25))
    ctx.font = '700 11px system-ui,sans-serif'
    if (s.text !== label) {
      s.text = label
      s.tw = ctx.measureText(label).width
    }
    const bw = s.tw + 16
    ctx.fillStyle = badgeColor
    ctx.beginPath()
    ctx.roundRect(-bw / 2, -21, bw, 18, 9)
    ctx.fill()
    ctx.fillStyle = badgeTextColor
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, 0, -11.5)
    ctx.restore()

    /* loose petals flutter down */
    for (let i = s.petals.length - 1; i >= 0; i--) {
      const p = s.petals[i]
      p.life -= dt * 0.7
      if (p.life <= 0) {
        s.petals[i] = s.petals[s.petals.length - 1]
        s.petals.pop()
        continue
      }
      p.vx *= 1 - dt * 2
      p.vy += (38 - p.vy) * dt * 2.5
      p.x += (p.vx + Math.sin(p.life * 9 + p.c) * 18) * dt
      p.y += p.vy * dt
      ctx.globalAlpha = Math.min(1, p.life * 3)
      ctx.fillStyle = flowerColors[p.c % nf]
      ctx.beginPath()
      ctx.ellipse(p.x, p.y, 3, 1.6, p.life * 7 + p.c, 0, TAU)
      ctx.fill()
    }
    ctx.globalAlpha = 1

    return !reduced && (s.grab || s.th !== 0 || s.om !== 0 || s.petals.length > 0)
  }

  const { ref } = useAnticCanvas(draw, enabled)

  // Keep a press on the seat from selecting text or scrolling the page.
  useEffect(() => {
    if (!enabled) return
    const guard = (e: MouseEvent | TouchEvent) => {
      if (isCovered(e, ref.current)) return
      const c = ref.current
      const p = 'touches' in e ? e.touches[0] : e
      if (!c || !p) return
      const r = c.getBoundingClientRect()
      if (Math.hypot(p.clientX - r.left - s.sx, p.clientY - r.top - s.sy) < 30) {
        e.preventDefault()
        s.press = true
      }
    }
    window.addEventListener('mousedown', guard)
    window.addEventListener('touchstart', guard, { passive: false })
    return () => {
      window.removeEventListener('mousedown', guard)
      window.removeEventListener('touchstart', guard)
    }
  }, [enabled])

  return (
    <AnticHost canvasRef={ref} bleed={[0, SIDE, length + DROP, SIDE]} className={className} style={style}>
      {children}
      {enabled && <span style={hiddenText}>{label}</span>}
    </AnticHost>
  )
}
