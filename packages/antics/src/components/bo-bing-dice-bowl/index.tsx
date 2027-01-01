import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, TAU, clamp, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'
import { CanvasResult } from '../../core/canvas-text'
import { isCovered } from '../../core/press'

export interface BoBingDiceBowlProps extends AnticProps {
  /** The element the bowl sits on. */
  children: ReactNode
  /** Which end of the top edge the bowl sits at. Default `"right"`. */
  side?: 'left' | 'right'
  /** Porcelain colour. Default off-white. */
  color?: string
  /** Glaze line colour. Default cobalt blue. */
  accent?: string
  /** Change this value to throw the dice from code. */
  trigger?: unknown
  /** Called when the dice settle, with the six faces and the rank name ("" for none). */
  onRoll?: (faces: number[], rank: string) => void
  className?: string
  style?: CSSProperties
}

interface Die {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  a: number
  spin: number
  face: number
  /** Distance left before the tumbling die shows another face. */
  tick: number
}

const TOP = 124 // canvas reach above the element
const SIDE = 20
const FLOOR = 46 // radius of the bowl floor, in floor units
const R = 9.5 // die collision radius
const KY = 0.36 // how much the floor is squashed by the viewing angle
const MAX_SPARKS = 28
const RANKS = ['Roll again', '一秀 · Yixiu', '二举 · Erju', '四进 · Sijin', '三红 · Sanhong', '对堂 · Duitang', '状元 · Zhuangyuan']
const OPENING = [4, 2, 6, 4, 1, 3]
const OPENING_RANK = /* @__PURE__ */ rankOf(OPENING)
// pip positions per face, in units of the half-face
const PIPS: number[][] = [
  [0, 0],
  [-1, -1, 1, 1],
  [-1, -1, 0, 0, 1, 1],
  [-1, -1, 1, -1, -1, 1, 1, 1],
  [-1, -1, 1, -1, 0, 0, -1, 1, 1, 1],
  [-1, -1, 1, -1, -1, 0, 1, 0, -1, 1, 1, 1],
]

/** Bo Bing rank of six faces: 0 nothing, up to 6 for the top prize. */
function rankOf(faces: number[]): number {
  const n = [0, 0, 0, 0, 0, 0, 0]
  for (const f of faces) n[f]++
  const most = Math.max(...n)
  if (n[4] >= 4 || most >= 5) return 6
  if (most === 1) return 5
  if (n[4] === 3) return 4
  if (most === 4) return 3
  return n[4]
}

/** Distance from point p to the stretch a-b the cursor covered since the last frame. */
function distSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax
  const dy = by - ay
  const k = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1)
  return Math.hypot(px - ax - dx * k, py - ay - dy * k)
}

/**
 * A porcelain bowl with six dice sits on whatever you wrap. Click it to throw:
 * the dice clatter around, settle, and the bowl names the Bo Bing rank.
 */
export function BoBingDiceBowl({
  children,
  side = 'right',
  color = '#f6f7fb',
  accent = '#2f5fd0',
  trigger,
  onRoll,
  className,
  style,
  ...schedule
}: BoBingDiceBowlProps) {
  const enabled = useEnabled(schedule)
  const [result, setResult] = useState('')
  const s = useRef({
    turns: 0,
    dice: [] as Die[],
    sparks: [] as { x: number; y: number; vx: number; vy: number; life: number }[],
    rolling: false,
    rank: OPENING_RANK,
    /** Label fade, 0 to 1. */
    lab: 1,
    /** Cursor position last frame, so a fast sweep cannot jump over a die. */
    qx: -1e4,
    qy: 0,
    pending: false,
    last: trigger,
    cx: 0,
    cy: 0,
  }).current

  if (!s.dice.length) {
    // an opening throw that already scored, so the label has something to say
    for (let i = 0; i < 6; i++) {
      const a = i * 1.26
      const d = i < 5 ? 25 : 0
      s.dice.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, z: 0, vx: 0, vy: 0, vz: 0, a: i * 0.9, spin: 0, face: OPENING[i], tick: 0 })
    }
  }

  const inBowl = (x: number, y: number) => ((x - s.cx) / 64) ** 2 + ((y - s.cy - 6) / 36) ** 2 < 1

  const draw = ({ ctx, w, h, dt, pointer, reduced }: Frame) => {
    const bw = w - SIDE * 2
    if (bw <= 0) return
    const cx = (s.cx = side === 'right' ? SIDE + Math.max(bw - 78, bw / 2) : SIDE + Math.min(78, bw / 2))
    const cy = (s.cy = TOP - 37)
    const fy = cy + 2
    ctx.clearRect(0, 0, w, h)

    const fire = s.pending
    s.pending = false
    const qx = s.qx < -1e3 ? pointer.x : s.qx
    const qy = s.qx < -1e3 ? pointer.y : s.qy
    s.qx = pointer.x
    s.qy = pointer.y
    const dice = s.dice

    if (fire) {
      s.rolling = true
      s.lab = 0
      for (const d of dice) {
        const a = rand(0, TAU)
        const v = rand(170, 330)
        d.vx = Math.cos(a) * v
        d.vy = Math.sin(a) * v
        // dice already in the air are not thrown higher, so quick clicks keep them in the bowl
        if (d.z < 12) d.vz = rand(170, 270)
        d.spin = rand(-16, 16)
        if (reduced) {
          // no tumbling: the dice simply show a new throw where they lie
          d.vx = d.vy = d.vz = 0
          d.face = 1 + ((Math.random() * 6) | 0)
          d.a = rand(0, TAU)
        }
      }
    } else if (!s.rolling && !reduced && Math.hypot(pointer.vx, pointer.vy) > 220) {
      // a quick sweep through the bowl slides the dice about without re-rolling them
      const px = pointer.x - cx
      const py = (pointer.y - fy) / KY
      for (const d of dice) {
        if (distSeg(d.x, d.y, qx - cx, (qy - fy) / KY, px, py) < 16) {
          d.vx += pointer.vx * 0.25
          d.vy += pointer.vy * 0.5
        }
      }
    }

    /* physics on the bowl floor: a disc seen at an angle */
    let moving = false
    for (let i = 0; i < 6; i++) {
      const d = dice[i]
      const sp = Math.hypot(d.vx, d.vy)
      if (sp < 7 && d.z === 0 && d.vz === 0) {
        d.vx = d.vy = 0
        continue
      }
      moving = true
      const drag = 1 - (d.z > 0 ? 0.5 : 3.2) * dt
      d.vx *= drag
      d.vy *= drag
      d.x += d.vx * dt
      d.y += d.vy * dt
      d.vz -= 1100 * dt
      d.z += d.vz * dt
      if (d.z <= 0) {
        d.z = 0
        d.vz = d.vz < -70 ? -d.vz * 0.45 : 0
      }
      d.a += d.spin * dt
      d.spin *= 1 - 2.2 * dt
      if (s.rolling && (d.tick -= sp * dt) <= 0) {
        d.tick = 13
        d.face = 1 + ((Math.random() * 6) | 0)
      }
      const far = Math.hypot(d.x, d.y)
      if (far > FLOOR - R) {
        // bounce off the bowl wall
        const nx = d.x / far
        const ny = d.y / far
        const vn = d.vx * nx + d.vy * ny
        d.x = nx * (FLOOR - R)
        d.y = ny * (FLOOR - R)
        if (vn > 0) {
          d.vx -= 1.7 * vn * nx
          d.vy -= 1.7 * vn * ny
          d.spin = -d.spin * 0.8
        }
      }
      for (let j = 0; j < 6; j++) {
        const o = dice[j]
        const dx = o.x - d.x
        const dy = o.y - d.y
        const gap = Math.hypot(dx, dy)
        if (j === i || gap >= R * 2 || gap < 0.01) continue
        const nx = dx / gap
        const ny = dy / gap
        const push = (R * 2 - gap) / 2
        d.x -= nx * push
        d.y -= ny * push
        o.x += nx * push
        o.y += ny * push
        const vn = (d.vx - o.vx) * nx + (d.vy - o.vy) * ny
        if (vn > 0) {
          d.vx -= vn * nx * 0.9
          d.vy -= vn * ny * 0.9
          o.vx += vn * nx * 0.9
          o.vy += vn * ny * 0.9
        }
      }
    }
    if (s.rolling && !moving) {
      s.rolling = false
      const faces = dice.map((d) => d.face)
      s.rank = rankOf(faces)
      setResult(`Roll ${++s.turns}. ${faces.join(', ')}. ${RANKS[s.rank]}`)
      onRoll?.(faces, s.rank ? RANKS[s.rank].slice(5) : '')
      if (!reduced) for (let i = 0; i < s.rank * 4 && s.sparks.length < MAX_SPARKS; i++) s.sparks.push({ x: cx + rand(-40, 40), y: cy, vx: rand(-80, 80), vy: rand(-240, -90), life: 1 })
    }
    if (!s.rolling) s.lab = reduced ? 1 : Math.min(1, s.lab + dt * 3)

    /* bowl: body, foot, opening, floor */
    ctx.lineJoin = 'round'
    ctx.fillStyle = color
    ctx.strokeStyle = accent
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(cx - 60, cy)
    ctx.bezierCurveTo(cx - 58, cy + 24, cx - 34, cy + 33, cx - 22, cy + 33)
    ctx.lineTo(cx - 20, cy + 37)
    ctx.lineTo(cx + 20, cy + 37)
    ctx.lineTo(cx + 22, cy + 33)
    ctx.bezierCurveTo(cx + 34, cy + 33, cx + 58, cy + 24, cx + 60, cy)
    ctx.fill()
    ctx.globalAlpha = 0.55
    ctx.stroke()
    ctx.beginPath()
    ctx.ellipse(cx, cy + 5, 51, 23, 0, 0.5, Math.PI - 0.5)
    ctx.stroke()
    ctx.globalAlpha = 1
    ctx.beginPath()
    ctx.ellipse(cx, cy, 60, 25, 0, 0, TAU)
    ctx.fill()
    ctx.fillStyle = 'rgba(70,90,130,.16)'
    ctx.fill()
    ctx.lineWidth = 2.5
    ctx.stroke()
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.ellipse(cx, fy + 3, 49, 19, 0, 0, TAU)
    ctx.fill()

    /* dice, far ones first */
    dice.sort((a, b) => a.y - b.y)
    for (const d of dice) {
      const x = cx + d.x
      const y = fy + d.y * KY
      ctx.fillStyle = 'rgba(20,30,60,.22)'
      ctx.beginPath()
      ctx.ellipse(x, y + 5, 9, 4, 0, 0, TAU)
      ctx.fill()
      ctx.save()
      ctx.translate(x, y - d.z * 0.5 + 5)
      ctx.lineWidth = 3.5
      // the top face drawn five times, stepping up: the lower four make the side
      for (let k = 0; k < 5; k++) {
        if (k) ctx.restore()
        ctx.translate(0, -2)
        ctx.save()
        ctx.scale(1, 0.55)
        ctx.rotate(d.a)
        ctx.fillStyle = ctx.strokeStyle = k < 4 ? '#bdb49c' : '#fffdf4'
        ctx.fillRect(-5.5, -5.5, 11, 11)
        ctx.strokeRect(-5.5, -5.5, 11, 11)
      }
      const pips = PIPS[d.face - 1]
      // Chinese dice: the one and the four are red
      ctx.fillStyle = d.face === 1 || d.face === 4 ? '#d8232e' : '#1c2230'
      ctx.beginPath()
      for (let k = 0; k < pips.length; k += 2) {
        const r = d.face === 1 ? 2.8 : 1.5
        ctx.moveTo(pips[k] * 3.9 + r, pips[k + 1] * 3.9)
        ctx.arc(pips[k] * 3.9, pips[k + 1] * 3.9, r, 0, TAU)
      }
      ctx.fill()
      ctx.restore()
      ctx.restore()
    }

    /* the rank, on a small dark tag so it reads on any page */
    if (s.lab > 0) {
      const e = s.lab * (2 - s.lab)
      const text = RANKS[s.rank]
      ctx.font = '600 12px system-ui,sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      const tw = ctx.measureText(text).width / 2 + 9
      const ty = cy - 42 - e * 6
      ctx.globalAlpha = e
      ctx.fillStyle = '#141821'
      ctx.strokeStyle = '#f4c24f'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.arc(cx - tw + 11, ty, 11, Math.PI / 2, Math.PI * 1.5)
      ctx.arc(cx + tw - 11, ty, 11, -Math.PI / 2, Math.PI / 2)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = s.rank ? '#f4c24f' : '#c3cad8'
      ctx.fillText(text, cx, ty + 0.5)
    }

    /* a few gold sparks for a scoring throw */
    ctx.fillStyle = '#f4c24f'
    for (let i = s.sparks.length - 1; i >= 0; i--) {
      const p = s.sparks[i]
      if ((p.life -= dt * 1.5) <= 0) {
        s.sparks[i] = s.sparks[s.sparks.length - 1]
        s.sparks.pop()
        continue
      }
      p.vy += 420 * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      ctx.globalAlpha = p.life
      ctx.beginPath()
      ctx.arc(p.x, p.y, 1.6, 0, TAU)
      ctx.fill()
    }
    ctx.globalAlpha = 1

    return !reduced && (moving || s.rolling || s.lab < 1 || s.sparks.length > 0)
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)

  // Throw when `trigger` changes (not on mount).
  useEffect(() => {
    if (s.last === trigger) return
    s.last = trigger
    s.pending = true
    wake()
  }, [trigger])

  // A press on the bowl throws, even one shorter than a frame, and never starts a text selection.
  useEffect(() => {
    if (!enabled) return
    const guard = (e: MouseEvent) => {
      if (isCovered(e, ref.current)) return
      const r = ref.current?.getBoundingClientRect()
      if (r && inBowl(e.clientX - r.left, e.clientY - r.top)) {
        e.preventDefault()
        s.pending = true
        wake()
      }
    }
    window.addEventListener('mousedown', guard)
    return () => window.removeEventListener('mousedown', guard)
  }, [enabled])

  return (
    <AnticHost canvasRef={ref} bleed={[TOP, SIDE, 0, SIDE]} className={className} style={style}>
      {children}
      {enabled && <CanvasResult initial={`Starting dice. ${OPENING.join(', ')}. ${RANKS[OPENING_RANK]}`} result={result} />}
    </AnticHost>
  )
}
