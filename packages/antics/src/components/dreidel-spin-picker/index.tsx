import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, TAU, clamp, prefersReducedMotion, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'
import { CanvasResult } from '../../core/canvas-text'
import { isCovered } from '../../core/press'

export interface DreidelSpinPickerProps extends AnticProps {
  /** The card or panel whose top edge the dreidel spins along. */
  children: ReactNode
  /** What is written on the four faces. Default the four dreidel letters. */
  labels?: [string, string, string, string]
  /** Change this number to spin the dreidel from your own code (a button, a shortcut). */
  spin?: number
  /** Called when it topples, with the face that ended up showing. */
  onLand?: (index: number, label: string) => void
  /** Body colour. */
  color?: string
  /** Colour of the letters and the stem. */
  accent?: string
  className?: string
  style?: CSSProperties
}

const TOP = 70 // canvas reach above the element
const SIDE = 26 // and to each side
const EDGE = 18 // how close to a corner the tip may get
const A = 9 // half the width of one face
const TIP = 9 // height of the point
const BODY = 20
const STEM = 9
const REACH = 24 // press or flick within this distance of the dreidel
const QUARTER = Math.PI / 2
/** Where a lying dreidel stops resting on its point and rolls onto its shoulder. */
const ROLL = Math.PI / 4
const SHOULDER = A * Math.SQRT2

/**
 * A dreidel rests on the top edge of whatever you wrap. Flick or press it and
 * it spins, wanders along the edge, bumps off the corners, wobbles and finally
 * topples to show one of its four faces: a tiny four-way random picker.
 */
export function DreidelSpinPicker({
  children,
  labels = ['נ', 'ג', 'ה', 'ש'],
  spin,
  onLand,
  color = '#3f7fe0',
  accent = '#f7d774',
  className,
  style,
  ...schedule
}: DreidelSpinPickerProps) {
  const enabled = useEnabled(schedule)
  const [landed, setLanded] = useState({ turn: 0, face: 0 })
  const s = useRef({
    x: -1, // tip position along the top edge, px from the element's left
    vx: 0,
    th: QUARTER, // rotation about its own axis
    w: 0, // spin speed, rad/s
    w0: 1,
    dir: 1,
    tilt: QUARTER, // lean from upright; a quarter turn is lying flat
    tv: 0,
    side: 1, // which way it falls
    mode: 0, // 0 resting, 1 spinning, 2 toppling
    win: 0,
    goal: QUARTER, // rotation that turns the winning face to the viewer
    prec: 0,
    pop: 1, // result bubble, 0 to 1
    cool: 0,
    tap: false, // a press waiting for the next frame
    qx: -1e4, // pointer at the last frame
    qy: 0,
    hx: -1e4, // hit-test centre, canvas px
    hy: 0,
  }).current

  /** Pick the face most turned to the viewer and remember how to square it up. */
  const settle = () => {
    let best = -2
    for (let k = 0; k < 4; k++) {
      const v = Math.sin(s.th + k * QUARTER)
      if (v > best) {
        best = v
        s.win = k
      }
    }
    const off = QUARTER - (s.th + s.win * QUARTER)
    s.goal = s.th + Math.atan2(Math.sin(off), Math.cos(off))
  }

  const land = () => {
    const face = s.win
    // A second spin can land on the same face and still needs announcing.
    setLanded((last) => ({ turn: last.turn + 1, face }))
    onLand?.(face, labels[face])
  }

  const kick = (power: number, vx: number) => {
    s.cool = 0.3
    if (prefersReducedMotion()) {
      // no spinning: just lay a random face up
      s.th = QUARTER * (rand(0, 4) | 0)
      settle()
      s.th = s.goal
      s.mode = 0
      s.pop = 1
      land()
      return
    }
    if (s.mode !== 1) {
      s.dir = vx < 0 ? -1 : 1
      s.w = 0
    }
    s.w = s.w0 = Math.min(46, s.w + power)
    s.vx = clamp(s.vx + vx, -190, 190)
    s.mode = 1
    s.pop = 0
  }

  const draw = ({ ctx, w, h, dt, t, pointer }: Frame) => {
    const span = w - SIDE * 2
    ctx.clearRect(0, 0, w, h)
    if (span <= EDGE * 2) return false
    const hi = span - EDGE
    if (s.x < 0) s.x = span * 0.3
    s.x = clamp(s.x, EDGE, hi)

    /* a press on it, or a fast swipe through it, sets it spinning */
    const near = pathDist(s.qx, s.qy, pointer.x, pointer.y, s.hx, s.hy) < REACH
    const speed = Math.hypot(pointer.vx, pointer.vy)
    s.cool -= dt
    if (near) {
      if (s.tap) kick(rand(28, 38), pointer.vx ? clamp(pointer.vx * 0.2, -90, 90) : rand(-70, 70))
      else if (s.cool < 0 && !pointer.down && speed > 320) kick(clamp(18 + speed / 50, 24, 42), clamp(pointer.vx * 0.22, -170, 170))
    }
    s.tap = false
    s.qx = pointer.x
    s.qy = pointer.y

    if (s.mode === 1) {
      s.w -= (0.35 * s.w + 2.2) * dt
      s.th += s.dir * s.w * dt
      const k = clamp(s.w / s.w0, 0, 1)
      // the slower it turns, the wider and quicker it wobbles
      s.prec += dt * (5 + 9 * (1 - k))
      const lean = (0.04 + 0.3 * (1 - k) * (1 - k)) * Math.sin(s.prec)
      s.tilt += (lean - s.tilt) * Math.min(1, 14 * dt)
      s.vx += Math.sin(t * 1.7) * 50 * dt
      s.vx *= Math.exp(-0.7 * dt)
      s.x += s.vx * dt
      if (s.x < EDGE || s.x > hi) {
        s.x = clamp(s.x, EDGE, hi)
        s.vx *= -0.7
        s.w *= 0.9
      }
      if (s.w < 5) {
        s.mode = 2
        // fall the way it leans, but never off the end of the card
        s.side = s.x < 52 ? 1 : s.x > span - 52 ? -1 : s.tilt < 0 ? -1 : 1
        s.tv = s.side * 1.5
        settle()
      }
    } else {
      s.th += (s.goal - s.th) * Math.min(1, 12 * dt)
      if (s.mode === 2) {
        s.tv += s.side * 30 * (0.2 + Math.abs(Math.sin(s.tilt))) * dt
        s.tilt += s.tv * dt
        s.vx *= Math.exp(-5 * dt)
        s.x = clamp(s.x + s.vx * dt, EDGE, hi)
        if (s.tilt * s.side >= QUARTER) {
          s.tilt = s.side * QUARTER
          s.tv *= -0.35
          if (Math.abs(s.tv) < 0.7) {
            s.tv = s.vx = s.mode = 0
            land()
          }
        }
      } else {
        s.tilt = (s.tilt < 0 ? -1 : 1) * QUARTER
        s.pop = Math.min(1, s.pop + dt * 4)
      }
    }

    const cx = SIDE + s.x
    const lean = Math.abs(s.tilt)
    const sg = s.tilt < 0 ? -1 : 1
    const lie = lean / QUARTER
    s.hx = cx + sg * 21 * lie
    s.hy = TOP - 20 + 11 * lie

    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'

    /* contact shadow on the edge */
    ctx.fillStyle = 'rgba(0,0,0,.22)'
    ctx.beginPath()
    ctx.ellipse(cx + sg * 20 * lie * lie, TOP, 8 + 14 * lie * lie, 2, 0, 0, TAU)
    ctx.fill()

    /* the dreidel, in its own frame: point at the origin, stem up */
    ctx.save()
    if (lean > ROLL) {
      ctx.translate(cx + sg * SHOULDER, TOP)
      ctx.rotate(s.tilt)
      ctx.translate(-sg * A, TIP)
    } else {
      ctx.translate(cx, TOP)
      ctx.rotate(s.tilt)
    }
    const top = -TIP - BODY
    ctx.fillStyle = accent
    ctx.fillRect(-2, top - STEM, 4, STEM + 1)
    ctx.beginPath()
    ctx.arc(0, top - STEM, 3, 0, TAU)
    ctx.fill()
    const ink = clamp((16 - s.w) / 8, 0, 1) // letters blur away at speed
    ctx.font = '700 14px system-ui,sans-serif'
    for (let k = 0; k < 4; k++) {
      const phi = s.th + k * QUARTER
      const face = Math.sin(phi) // how squarely this face looks at the viewer
      if (face < 0.03) continue
      const mid = A * Math.cos(phi)
      const half = A * face
      ctx.beginPath()
      ctx.moveTo(mid - half, top)
      ctx.lineTo(mid + half, top)
      ctx.lineTo(mid + half, -TIP)
      ctx.lineTo(0, 0)
      ctx.lineTo(mid - half, -TIP)
      ctx.closePath()
      ctx.fillStyle = color
      ctx.fill()
      ctx.fillStyle = `rgba(0,0,0,${0.42 * (1 - face)})`
      ctx.fill()
      if (ink > 0) {
        ctx.save()
        ctx.translate(mid, top + BODY / 2)
        ctx.scale(face, 1)
        ctx.globalAlpha = ink
        ctx.fillStyle = accent
        ctx.fillText(labels[k], 0, 1, A * 2 - 3)
        ctx.restore()
      }
    }
    ctx.restore()

    /* the result pops up above it once it has landed */
    if (s.pop > 0) {
      const p = s.pop - 1
      const label = labels[s.win]
      ctx.save()
      ctx.translate(cx + sg * 21, TOP - 46)
      ctx.scale(1 + 2.7 * p * p * p + 1.7 * p * p, 1 + 2.7 * p * p * p + 1.7 * p * p)
      ctx.font = '700 15px system-ui,sans-serif'
      const half = Math.max(0.01, (ctx.measureText(label).width - 10) / 2)
      ctx.lineCap = 'round'
      ctx.lineWidth = 26
      ctx.strokeStyle = color
      ctx.beginPath()
      ctx.moveTo(-half, 0)
      ctx.lineTo(half, 0)
      ctx.stroke()
      ctx.fillStyle = accent
      ctx.fillText(label, 0, 1)
      ctx.restore()
    }

    return s.mode > 0 || s.pop < 1 || Math.abs(s.goal - s.th) > 0.01
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)

  // `spin` works like a trigger: every new value starts a spin.
  const seen = useRef(spin)
  useEffect(() => {
    if (seen.current === spin) return
    seen.current = spin
    if (!enabled) return
    kick(rand(30, 40), rand(-110, 110))
    wake()
  })

  // Stop the press from selecting text or scrolling, but only when it lands on the dreidel.
  useEffect(() => {
    if (!enabled) return
    const guard = (e: MouseEvent | TouchEvent) => {
      if (isCovered(e, ref.current)) return
      const c = ref.current
      const p = 'touches' in e ? e.touches[0] : e
      if (!c || !p) return
      const r = c.getBoundingClientRect()
      if (Math.hypot(p.clientX - r.left - s.hx, p.clientY - r.top - s.hy) < REACH) e.preventDefault()
    }
    const press = (e: PointerEvent) => {
      if (isCovered(e, ref.current)) return
      // the page's own controls win over the toy
      if (!e.button && !(e.target as Element).closest?.('a,button,input,select,textarea,label,summary,[role=button],[contenteditable]')) s.tap = true
    }
    window.addEventListener('pointerdown', press)
    window.addEventListener('mousedown', guard)
    window.addEventListener('touchstart', guard, { passive: false })
    return () => {
      window.removeEventListener('pointerdown', press)
      window.removeEventListener('mousedown', guard)
      window.removeEventListener('touchstart', guard)
    }
  }, [enabled])

  return (
    <AnticHost canvasRef={ref} bleed={[TOP, SIDE, 0, SIDE]} className={className} style={style}>
      {children}
      {enabled && (
        <CanvasResult
          initial={`Starting face. ${labels[0]}`}
          result={landed.turn ? `Spin ${landed.turn}. ${labels[landed.face]}` : ''}
        />
      )}
    </AnticHost>
  )
}

/** Distance from (x, y) to the path the pointer took since the last frame, so a fast swipe cannot jump over it. */
function pathDist(ax: number, ay: number, bx: number, by: number, x: number, y: number) {
  const dx = bx - ax
  const dy = by - ay
  const k = ax < -1e3 ? 1 : clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1)
  return Math.hypot(ax + dx * k - x, ay + dy * k - y)
}
