import { useEffect, useRef, type CSSProperties } from 'react'
import { AnticHost, clamp, pick, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'

export interface OrderBoxTapeSealProps extends AnticProps {
  /** Set it to true when the order is confirmed: the box is packed, taped and labelled. */
  sealed?: boolean
  /** Text on the label, for example the order number. Default `"Order 1042"`. */
  label?: string
  /** Number of things in the box. Default 3. */
  items?: number
  /** Width of the box in px. Default 170. */
  size?: number
  /** Cardboard colour. Default `"#d3a066"`. */
  color?: string
  /** Tape colour. Default `"#5ec8b0"`. */
  tape?: string
  /** Colours of the things inside. */
  itemColors?: string[]
  /** Called when the label is on. */
  onSealed?: () => void
  className?: string
  style?: CSSProperties
}

const COLORS = ['#ff7a90', '#6aa8ff', '#ffd166', '#b28cff']
const TOP = 170
const SIDE = 150
const FOOT = 46
const { abs, cos, hypot, max, min, PI, sin } = Math
const step = (t: number, from: number, to: number) => {
  const u = clamp((t - from) / (to - from), 0, 1)
  return u * u * (3 - 2 * u)
}

/**
 * A cardboard box that packs itself: the things drop in, the flaps fold shut,
 * tape runs along the seam and the label slaps on. Pick it up and shake it to
 * hear, or rather see, what is inside, and throw it to watch it thump down.
 */
export function OrderBoxTapeSeal({
  sealed = false,
  label = 'Order 1042',
  items = 3,
  size = 170,
  color = '#d3a066',
  tape = '#5ec8b0',
  itemColors = COLORS,
  onSealed,
  className,
  style,
  ...schedule
}: OrderBoxTapeSealProps) {
  const enabled = useEnabled(schedule)
  const hit = useRef<HTMLButtonElement | null>(null)
  const s = useRef({
    t: 0, // seconds into the packing
    // the box, measured from its place on the floor
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    a: 0,
    va: 0,
    squash: 0,
    vs: 0,
    held: false,
    gx: 0,
    gy: 0,
    moved: 0,
    // the loose things inside
    ix: 0,
    iv: 0,
    iy: 0,
    ivy: 0,
    labelled: false,
    knocks: [] as { x: number; y: number; a: number; age: number; r: number; dust: boolean }[],
  }).current

  const puff = (x: number, y: number, n: number, dust: boolean) => {
    for (let i = 0; i < n && s.knocks.length < 50; i++) s.knocks.push({ x: x + (dust ? rand(-size / 2, size / 2) : 0), y, a: rand(0, 6.28), age: 0, r: rand(0.6, 1.2), dust })
  }

  const draw = ({ ctx, w, h, dt, pointer, reduced }: Frame) => {
    ctx.clearRect(0, 0, w, h)
    const W = size
    const H = size * 0.56
    const D = size * 0.26 // how much of the top we see
    const cx = w / 2
    const floor = h - FOOT
    const END = 2.15
    if (!sealed) s.t = 0
    else if (s.t < END) {
      s.t = reduced ? END : min(END, s.t + dt)
      if (s.t > 1.98 && !s.labelled) {
        s.labelled = true
        s.vs = 2.6
        puff(cx - W * 0.1, floor - H * 0.45, reduced ? 0 : 9, false)
        onSealed?.()
      }
    }
    if (!sealed) s.labelled = false

    /* the box: carried, thrown, back to its place */
    let busy = sealed && s.t < END
    if (s.held && !pointer.down) {
      s.held = false
      if (s.moved < 8) {
        // a tap makes it hop
        s.vy = -430
        s.va = rand(-3, 3) || 2
        s.iv = rand(500, 800) * (Math.random() < 0.5 ? -1 : 1)
        s.ivy = -500
      } else {
        s.vx = clamp(pointer.vx, -900, 900)
        s.vy = clamp(pointer.vy, -900, 700)
      }
    }
    const px = s.vx
    const py = s.vy
    if (s.held) {
      busy = true
      const k = min(1, dt * 24)
      const tx = clamp(pointer.x - s.gx, -cx + W / 2 - 40, cx - W / 2 + 40)
      const ty = clamp(pointer.y - s.gy, -(floor - H * 0.6), 0)
      s.moved += hypot(tx - s.x, ty - s.y) * k
      s.vx = ((tx - s.x) * k) / max(dt, 0.004)
      s.vy = ((ty - s.y) * k) / max(dt, 0.004)
      s.x += (tx - s.x) * k
      s.y += (ty - s.y) * k
      s.va += ((clamp(s.vx * 0.00035, -0.4, 0.4) - s.a) * 190 - s.va * 13) * dt
    } else if (!reduced) {
      s.vy += 2100 * dt
      s.y += s.vy * dt
      if (s.y >= 0) {
        s.y = 0
        if (s.vy > 150) {
          s.vs = min(5, s.vy * 0.006)
          puff(cx + s.x, floor, 10, true)
          s.iv += rand(-300, 300)
          s.ivy = -s.vy * 0.5
        }
        s.vy = s.vy > 150 ? s.vy * -0.28 : 0
        // slides back to where it belongs
        s.vx += (-s.x * 42 - s.vx * 9) * dt
        s.va += (-s.a * 420 - s.va * 20) * dt
      } else s.vx += (-s.x * 6 - s.vx * 0.6) * dt
      s.x += s.vx * dt
      busy ||= abs(s.x) + abs(s.y) > 0.3 || abs(s.vx) + abs(s.vy) > 4 || abs(s.a) + abs(s.va) > 0.01
    } else s.x = s.y = 0
    s.a = reduced ? 0 : clamp(s.a + s.va * dt, -0.6, 0.6)

    /* what is inside keeps going when the box turns round, and knocks on the wall */
    const room = 14
    if (!reduced) {
      s.iv += -(s.vx - px) * 1.1 - s.ix * 22 * dt - s.iv * 2.4 * dt
      s.ivy += -(s.vy - py) * (s.held ? 0.9 : 0) + 1500 * dt
      s.ix += s.iv * dt
      s.iy += s.ivy * dt
      if (abs(s.ix) > room) {
        const d = s.ix > 0 ? 1 : -1
        if (abs(s.iv) > 190) {
          const p = min(1, abs(s.iv) / 900)
          s.va += d * p * 2.4
          s.x += d * p * 5
          if (items > 0) puff(cx + s.x + d * W * 0.53, floor + s.y - H * rand(0.25, 0.75), 3 + Math.round(p * 3), false)
        }
        s.ix = d * room
        s.iv *= -0.5
      }
      if (s.iy > 0 || s.iy < -26) {
        s.iy = clamp(s.iy, -26, 0)
        s.ivy *= -0.35
      }
      busy ||= abs(s.iv) > 12 || s.iy < -0.6
    }
    s.vs += (-s.squash * 330 - s.vs * 14) * dt
    s.squash = reduced ? 0 : clamp(s.squash + s.vs * dt, -0.16, 0.16)
    busy ||= abs(s.squash) + abs(s.vs) * 0.05 > 0.002

    ctx.fillStyle = `rgba(0,0,0,${0.36 * clamp(1 + s.y / 200, 0.2, 1)})`
    ctx.beginPath()
    ctx.ellipse(cx + s.x, floor + 1, W * 0.56 * (1 - s.y * -0.0012), 9, 0, 0, 7)
    ctx.fill()
    ctx.save()
    ctx.translate(cx + s.x, floor + s.y - H / 2)
    ctx.rotate(s.a)
    ctx.translate(0, H / 2)
    ctx.scale(1 + s.squash, 1 - s.squash)
    carton(ctx, W, H, D)
    ctx.restore()

    ctx.lineCap = 'round'
    for (let i = s.knocks.length - 1; i >= 0; i--) {
      const k = s.knocks[i]
      k.age += dt * (k.dust ? 1.9 : 3.4)
      if (k.age > 1) {
        s.knocks.splice(i, 1)
        continue
      }
      if (k.dust) {
        ctx.globalAlpha = 0.34 * (1 - k.age)
        ctx.fillStyle = '#e4d3ba'
        ctx.beginPath()
        ctx.arc(k.x + cos(k.a) * k.age * 40, k.y - k.age * 12 * k.r, 4 + k.age * 11 * k.r, 0, 7)
        ctx.fill()
      } else {
        const r = 6 + 34 * (1 - (1 - k.age) ** 2) * k.r
        ctx.globalAlpha = 1 - k.age
        ctx.strokeStyle = tape
        ctx.lineWidth = 3
        ctx.beginPath()
        ctx.moveTo(k.x + cos(k.a) * r, k.y + sin(k.a) * r)
        ctx.lineTo(k.x + cos(k.a) * (r + 9 * (1 - k.age)), k.y + sin(k.a) * (r + 9 * (1 - k.age)))
        ctx.stroke()
      }
    }
    ctx.globalAlpha = 1
    if (hit.current) hit.current.style.transform = `translate(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px)`
    return reduced ? s.held : busy || s.knocks.length > 0
  }

  /** The box seen from the front and a little above. (0, 0) is the middle of its lower front edge. */
  const carton = (ctx: CanvasRenderingContext2D, W: number, H: number, D: number) => {
    const t = s.t
    const quad = (fill: string, ...p: number[][]) => {
      ctx.beginPath()
      for (const [x, y] of p) ctx.lineTo(x, y)
      ctx.closePath()
      ctx.fillStyle = fill
      ctx.fill()
    }
    const board = (dark: number, ...p: number[][]) => {
      quad(color, ...p)
      quad(dark < 0 ? `rgba(255,255,255,${-dark})` : `rgba(70,30,0,${dark})`, ...p)
      ctx.strokeStyle = 'rgba(80,40,5,.35)'
      ctx.lineWidth = 1
      ctx.stroke()
    }
    // x from -1 to 1, depth 0 (front) to 1 (back), height above the rim
    const at = (x: number, d: number, up: number) => [(x * W * (1 - d * 0.16)) / 2, -H - d * D - up]
    const rim = [at(-1, 0, 0), at(1, 0, 0), at(1, 1, 0), at(-1, 1, 0)]
    const fold = (from: number, to: number, open: number) => open * (1 - step(t, from, to))
    const L = 0.5 // a flap reaches halfway
    const tall = W * 0.27

    // inside
    quad('#4a2d12', ...rim)
    quad('rgba(0,0,0,.35)', at(-1, 1, 0), at(1, 1, 0), at(0.9, 0.55, 0), at(-0.9, 0.55, 0))
    const back = fold(1, 1.35, 1.95)
    const side = fold(0.72, 1.05, 2.2)
    const front = fold(1.08, 1.42, 2.35)
    const flapBack = () => board(back > 1 ? 0.12 : -0.08, at(-1, 1, 0), at(1, 1, 0), at(0.98, 1 - L * cos(back), tall * sin(back)), at(-0.98, 1 - L * cos(back), tall * sin(back)))
    if (back > 1.2) flapBack()

    // the things drop in one after the other, or peek out while it is open
    if (side > 0.02) {
      ctx.save()
      ctx.beginPath()
      ctx.moveTo(-W * 2, -H * 4)
      ctx.lineTo(W * 2, -H * 4)
      ctx.lineTo(W * 2, -H)
      ctx.lineTo(W / 2, -H)
      ctx.lineTo(-W / 2, -H)
      ctx.lineTo(-W * 2, -H)
      ctx.clip()
      const n = min(6, Math.round(items))
      for (let i = 0; i < n; i++) {
        const z = W * 0.25
        const x = (n > 1 ? i / (n - 1) - 0.5 : 0) * W * 0.62 + s.ix * 0.5
        const sink = step(t, 0.1 + i * 0.09, 0.42 + i * 0.09)
        const hop = sin(clamp((t - i * 0.09) / 0.42, 0, 1) * PI) * W * 0.32
        const y = -H - D * (i % 2 ? 0.5 : 0.25) + z * 0.1 - hop + sink * z * 1.3 + s.iy * (0.6 + (i % 3) * 0.3)
        ctx.save()
        ctx.translate(x, y - z * 0.3)
        ctx.rotate((i % 2 ? 0.16 : -0.12) + hop * 0.004)
        ctx.fillStyle = itemColors[i % itemColors.length] || tape
        ctx.beginPath()
        if (i % 3 === 1) ctx.arc(0, 0, z * 0.5, 0, 7)
        else ctx.roundRect(-z / 2, -z / 2, z, z * 1.2, 5)
        ctx.fill()
        ctx.fillStyle = 'rgba(255,255,255,.4)'
        if (i % 3 === 1) {
          ctx.beginPath()
          ctx.arc(-z * 0.16, -z * 0.18, z * 0.12, 0, 7)
          ctx.fill()
        } else {
          ctx.fillRect(-z / 2, -z * 0.06, z, z * 0.16)
          ctx.fillRect(-z * 0.08, -z / 2, z * 0.16, z * 1.2)
        }
        ctx.restore()
      }
      ctx.restore()
    }

    for (const d of [-1, 1]) {
      const x = d * (1 - 0.46 * cos(side))
      board(side > 1.2 ? 0.02 : 0.1, at(d, 0, 0), at(d, 1, 0), at(x, 0.96, tall * 0.9 * sin(side)), at(x, 0.04, tall * 0.9 * sin(side)))
    }
    if (back <= 1.2) flapBack()

    // front wall, with corrugation and two printed arrows
    board(0, [-W / 2, 0], [W / 2, 0], at(1, 0, 0), at(-1, 0, 0))
    const g = ctx.createLinearGradient(-W / 2, 0, W / 2, 0)
    g.addColorStop(0, 'rgba(255,255,255,.18)')
    g.addColorStop(0.5, 'rgba(255,255,255,0)')
    g.addColorStop(1, 'rgba(70,30,0,.26)')
    ctx.fillStyle = g
    ctx.fillRect(-W / 2, -H, W, H)
    ctx.strokeStyle = 'rgba(80,40,5,.55)'
    ctx.lineWidth = W * 0.014
    ctx.beginPath()
    for (const d of [0, 1]) {
      const x = W * (0.31 + d * 0.085)
      ctx.moveTo(x, -H * 0.12)
      ctx.lineTo(x, -H * 0.34)
      ctx.moveTo(x - W * 0.025, -H * 0.26)
      ctx.lineTo(x, -H * 0.34)
      ctx.lineTo(x + W * 0.025, -H * 0.26)
    }
    ctx.stroke()
    board(front > 1.4 ? 0.14 : -0.12, at(-1, 0, 0), at(1, 0, 0), at(0.99, L * cos(front), tall * sin(front)), at(-0.99, L * cos(front), tall * sin(front)))

    // tape along the seam, then over both ends
    const run = step(t, 1.42, 1.82)
    if (run) {
      const x1 = -1 + 2 * run
      quad(tape, at(-1, 0.4, 0), at(x1, 0.4, 0), at(x1, 0.62, 0), at(-1, 0.62, 0))
      quad('rgba(255,255,255,.35)', at(-1, 0.53, 0), at(x1, 0.53, 0), at(x1, 0.58, 0), at(-1, 0.58, 0))
      if (run < 1) {
        const [rx, ry] = at(x1, 0.5, W * 0.09)
        ctx.lineWidth = W * 0.055
        ctx.strokeStyle = tape
        ctx.beginPath()
        ctx.arc(rx, ry, W * 0.075, 0, 7)
        ctx.stroke()
        ctx.lineWidth = 2
        ctx.strokeStyle = 'rgba(0,40,30,.4)'
        ctx.beginPath()
        ctx.arc(rx, ry, W * 0.05, 0, 7)
        ctx.moveTo(rx, ry)
        ctx.lineTo(rx + cos(run * 20) * W * 0.09, ry + sin(run * 20) * W * 0.09)
        ctx.stroke()
      }
    }
    // the label comes down out of nowhere
    const slap = step(t, 1.84, 1.98)
    if (slap) {
      const lw = W * 0.5
      const lh = H * 0.52
      ctx.save()
      ctx.globalAlpha *= slap
      ctx.translate(-W * 0.17, -H * 0.45)
      ctx.rotate(-0.05)
      ctx.scale(2.4 - 1.4 * slap, 2.4 - 1.4 * slap)
      ctx.fillStyle = '#fdfbf5'
      ctx.shadowColor = 'rgba(0,0,0,.3)'
      ctx.shadowBlur = 5
      ctx.shadowOffsetY = 2
      ctx.beginPath()
      ctx.roundRect(-lw / 2, -lh / 2, lw, lh, 3)
      ctx.fill()
      ctx.shadowColor = 'transparent'
      ctx.fillStyle = '#23262e'
      ctx.font = `700 ${W * 0.072}px system-ui,sans-serif`
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'left'
      ctx.fillText(label, -lw * 0.43, -lh * 0.24, lw * 0.86)
      for (let i = 0, x = -lw * 0.43; x < lw * 0.4; i++) {
        const b = W * [0.012, 0.006, 0.018, 0.006][(i * 7) % 4]
        ctx.fillRect(x, lh * 0.02, b, lh * 0.34)
        x += b + W * 0.009
      }
      ctx.restore()
    }
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)
  useEffect(wake, [sealed])

  return (
    <AnticHost canvasRef={ref} bleed={[TOP, SIDE, FOOT, SIDE]} className={className} style={{ width: size, height: size * 0.82, margin: '0 auto', ...style }}>
      {enabled && (
        <button
          ref={hit}
          type="button"
          aria-label={sealed ? `Shake the box, ${label}` : 'Shake the box'}
          onPointerDown={(e) => {
            if (e.button) return
            const r = ref.current!.getBoundingClientRect()
            s.gx = e.clientX - r.left - s.x
            s.gy = e.clientY - r.top - s.y
            s.moved = 0
            s.held = true
            wake()
          }}
          onClick={(e) => {
            if (e.detail) return
            s.vy = -430
            s.va = 3
            s.iv = pick([-700, 700])
            s.ivy = -500
            wake()
          }}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', padding: 0, border: 0, background: 'none', cursor: 'grab', touchAction: 'none' }}
        />
      )}
    </AnticHost>
  )
}
