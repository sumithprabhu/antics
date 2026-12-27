import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { clamp, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'

export interface ExportPrinterRollProps extends AnticProps {
  /** Real export progress, 0 to 1. Leave out while nothing is exporting. */
  value?: number
  /** Your export button. It keeps every click. */
  children?: ReactNode
  /** The download link, shown once `value` reaches 1. */
  result?: ReactNode
  /** Length of the finished sheet in px. Default 190. */
  length?: number
  /** Width of the paper in px. Default 190. */
  width?: number
  paperColor?: string
  /** Colour of the stripes across it. */
  stripeColor?: string
  inkColor?: string
  /** How stretchy the paper is. Default 1. */
  stretch?: number
  /** Accessible name of the progressbar. */
  label?: string
  className?: string
  style?: CSSProperties
}

const N = 15 // points down the paper
const SIDE = 60 // canvas reach beside the paper
const BELOW = 70
const SLOT = 9 // the slot under the button
const ROW = 17 // height of one printed line
const { abs, min, max, hypot, sin, PI } = Math

interface LoaderProps {
  /** Clears the canvas itself, so it can leave a picture that is still right. */
  draw: (frame: Frame, out: number) => boolean
  /** A press at canvas x, y. Return true if it landed on the toy. */
  press: (x: number, y: number) => boolean
  /** Arrow keys give -1 or 1, Space and Enter 0. */
  poke: (dir: number) => void
  done: boolean
  /** Seconds the canvas plays on over the finished content. */
  tail: number
  play: boolean
  w: number | string
  h: number
  /** Canvas reach past the box: top, right, bottom, left. */
  bleed: [number, number, number, number]
  label: string
  value?: number
  className?: string
  style?: CSSProperties
  children?: ReactNode
}

/** The box and canvas of the loader. `children` replace it in the very render `done` is set; the ending plays over them. */
function Loader({ draw, press, poke, done, tail, play, w, h, bleed, label, value, className, style, children }: LoaderProps) {
  const [t, r, b, l] = bleed
  const host = useRef<HTMLDivElement | null>(null)
  const [gone, setGone] = useState(done)
  const live = !done || !gone
  const out = useRef(0)
  const { ref, wake } = useAnticCanvas((f) => {
    out.current = done ? out.current + f.dt : 0
    if (done && (f.reduced || out.current > tail)) {
      f.ctx.clearRect(0, 0, f.w, f.h)
      setGone(true)
      return false
    }
    return draw(f, out.current)
  }, live)
  useEffect(() => {
    if (!done) setGone(false)
  }, [done])

  const latest = useRef(press)
  latest.current = press
  const on = play && !done
  useEffect(() => {
    const el = host.current
    if (!el || !on) return
    let mine = false
    const down = (e: PointerEvent) => {
      const box = ref.current!.getBoundingClientRect()
      mine = !e.button && latest.current(e.clientX - box.left, e.clientY - box.top)
      if (mine) wake()
    }
    // only a press on the toy itself keeps the page from scrolling
    const touch = (e: TouchEvent) => mine && e.preventDefault()
    el.addEventListener('pointerdown', down)
    el.addEventListener('touchstart', touch, { passive: false })
    return () => {
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('touchstart', touch)
    }
  }, [on])

  const wide = typeof w === 'string'
  const loading = !done && {
    role: 'progressbar',
    'aria-label': label,
    'aria-valuemin': 0,
    'aria-valuemax': 100,
    'aria-valuenow': value === undefined ? undefined : Math.round(value * 100),
    tabIndex: play ? 0 : undefined,
    onKeyDown: (e: KeyboardEvent) => {
      const dir = { ArrowLeft: -1, ArrowRight: 1, ' ': 0, Enter: 0 }[e.key]
      if (!on || dir === undefined) return
      e.preventDefault()
      poke(dir)
      wake()
    },
  }
  return (
    <div
      ref={host}
      data-antic=""
      className={className}
      {...loading}
      style={{
        position: 'relative',
        display: wide ? 'block' : 'inline-block',
        verticalAlign: 'middle',
        ...(!done && { width: w, height: h, userSelect: 'none', WebkitUserSelect: 'none' }),
        ...style,
      }}
    >
      {done && children}
      {live && (
        <canvas
          ref={ref}
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: `calc(50% - ${h / 2 + t}px)`,
            left: wide ? -l : `calc(50% - ${(w as number) / 2 + l}px)`,
            width: wide ? `calc(100% + ${l + r}px)` : (w as number) + l + r,
            height: h + t + b,
            pointerEvents: 'none',
            zIndex: 1,
          }}
        />
      )}
    </div>
  )
}

/**
 * An export that prints out of its own button. The sheet is as long as the
 * export is far; pull it and it stretches, swings and snaps back up.
 */
export function ExportPrinterRoll({
  value,
  children,
  result,
  length = 190,
  width = 190,
  paperColor = '#fbfaf3',
  stripeColor = '#c9ecd3',
  inkColor = '#3b4a63',
  stretch = 1,
  label = 'Exporting',
  className,
  style,
  ...schedule
}: ExportPrinterRollProps) {
  const enabled = useEnabled(schedule)
  const on = value !== undefined
  const v = clamp(value ?? 0, 0, 1)
  const done = v >= 1
  const s = useRef({
    x: new Float32Array(N), // sideways swing of every point, and its speed
    vx: new Float32Array(N),
    len: 0,
    pull: 0, // px the sheet is stretched, and how fast that changes
    dpull: 0,
    held: false,
    gx: 0,
    gy: 0,
    at: 1, // how far down it is held, 0 to 1
    bits: [] as number[][],
    still: '', // what the last reduced-motion picture showed
  }).current
  const cx = SIDE + width / 2

  const draw = ({ ctx, w, h, dt, t, pointer, reduced }: Frame, out: number) => {
    const { x, vx } = s
    const goal = 14 + (length - 14) * v
    if (v < 0.02 && s.len > goal + 40) s.len = 14
    const grown = reduced ? goal : s.len + (goal - s.len) * min(1, dt * 5)
    const feeding = abs(goal - grown) > 0.3
    s.len = grown

    /* pull and swing */
    if (s.held && !pointer.down) {
      s.held = false
      if (s.pull > 26 && !reduced) {
        // it snaps back up, shaking off bits of paper
        for (let i = 0; i < 12; i++) s.bits.push([cx + rand(-width / 2, width / 2), SLOT + s.len + s.pull, rand(-90, 90), -rand(20, 200), rand(2, 4), rand(0, 6)])
      }
    }
    const room = h - SLOT - s.len - 14
    if (s.held) {
      const far = pointer.y - s.gy
      // it gives less and less the further it is pulled
      const want = clamp(far > 0 ? (room * far * stretch) / (far * stretch + room) : far * 0.35, -s.len * 0.3, room)
      s.pull += (want - s.pull) * (reduced ? 1 : min(1, dt * 30))
      s.dpull = 0
    } else if (reduced) s.pull = s.dpull = 0
    else {
      for (let k = 0; k < 4; k++) {
        s.dpull += (-900 * s.pull - 11 * s.dpull) * (dt / 4)
        s.pull = clamp(s.pull + s.dpull * (dt / 4), -s.len * 0.55, room)
      }
    }
    let busy = feeding || s.held || done || s.bits.length > 0 || abs(s.pull) + abs(s.dpull) * 0.02 > 0.2
    const hold = max(1, Math.round(s.at * (N - 1)))
    const tug = () => {
      if (!s.held) return
      const to = clamp(pointer.x - s.gx, -SIDE + 14, SIDE - 14)
      for (let i = 1; i < N; i++) {
        const f = i <= hold ? (i / hold) ** 1.3 : 1
        x[i] += (to * f - x[i]) * (reduced || i === hold ? 1 : 0.25)
        vx[i] *= 0.8
      }
    }
    if (reduced) {
      x.fill(0)
      tug()
    } else {
      const q = dt / 6
      const mid = clamp(Math.round(((pointer.y - SLOT) / (s.len + s.pull)) * (N - 1)), 1, N - 1)
      if (enabled && !s.held && pointer.inside && pointer.y < SLOT + s.len && abs(pointer.x - cx - x[mid]) < width / 2) {
        // a breeze from the pointer going by
        for (let i = 1; i < N; i++) vx[i] += clamp(pointer.vx, -900, 900) * 0.9 * dt * (i / N) * 6
      }
      for (let k = 0; k < 6; k++) {
        for (let i = 1; i < N; i++) {
          const a = x[i - 1]
          const b = i < N - 1 ? x[i + 1] : 2 * x[i] - x[i - 1]
          vx[i] += ((a + b - 2 * x[i]) * 5200 - x[i] * 46 - vx[i] * 2.6) * q
        }
        for (let i = 1; i < N; i++) x[i] = clamp(x[i] + vx[i] * q, -SIDE + 6, SIDE - 6)
        tug()
      }
      for (let i = 1; i < N; i++) if (abs(x[i]) > 0.3 || abs(vx[i]) > 4) busy = true
      if (!busy) {
        x.fill(0)
        vx.fill(0)
      }
    }

    if (reduced) {
      // every render wakes the loop: keep the picture if it would come out the same.
      // Resizing wipes the canvas and puts miterLimit back to 10, so 9 means it is still there.
      const still = [s.len, s.pull, x, width, paperColor, stripeColor, inkColor].join()
      if (still === s.still && ctx.miterLimit === 9) return false
      s.still = still
      ctx.miterLimit = 9
    }
    ctx.clearRect(0, 0, w, h)

    /* the sheet: u goes from the slot (0) to its loose end (1) */
    const long = s.len + s.pull
    const drop = done ? out * out * 620 + out * 40 : 0
    const thin = 1 - clamp(s.pull / 900, -0.05, 0.12) // stretched paper narrows
    // how far the sheet leans at every point, evened out so its lines stay straight
    const lean0 = Array.from(x, (_, i) => {
      const a = max(0, i - 3)
      const b = min(N - 1, i + 3)
      return clamp((x[b] - x[a]) / (((b - a) * max(60, long)) / (N - 1)), -0.45, 0.45)
    })
    const at = (u: number, side: number): [number, number] => {
      const f = clamp(u, 0, 1) * (N - 1)
      const i = min(N - 2, f | 0)
      const lean = lean0[i] + (lean0[i + 1] - lean0[i]) * (f - i)
      const sway = x[i] + (x[i + 1] - x[i]) * (f - i) + (done ? sin(out * 9 + u * 2) * 26 * out : 0)
      return [cx + sway + side * (width / 2) * thin, SLOT + u * long - lean * side * (width / 2) * 0.55 + drop]
    }
    const rows = Math.ceil(s.len / ROW)
    ctx.save()
    ctx.globalAlpha = done ? clamp(1.9 - out * 3, 0, 1) : 1
    ctx.shadowColor = 'rgba(0,0,0,.4)'
    ctx.shadowBlur = 14
    ctx.shadowOffsetY = 6
    ctx.beginPath()
    for (let i = 0; i < N; i++) ctx.lineTo(...at(i / (N - 1), -1))
    for (let i = N - 1; i >= 0; i--) ctx.lineTo(...at(i / (N - 1), 1))
    if (done) {
      // the torn edge
      for (let i = 20; i >= 0; i--) {
        const [px, py] = at(0, i / 10 - 1)
        ctx.lineTo(px, py - (i % 2) * 6)
      }
    }
    ctx.closePath()
    ctx.fillStyle = paperColor
    ctx.fill()
    ctx.shadowColor = 'transparent'
    ctx.clip()
    // rows are printed at the slot, so the newest one is at the top and the first at the loose end
    for (let r = 0; r < rows; r++) {
      const u0 = 1 - ((r + 1) * ROW) / s.len
      const u1 = 1 - (r * ROW) / s.len
      const quad = (l: number, a: number, rr: number, b: number) => {
        const y0 = u0 + (u1 - u0) * a
        const y1 = u0 + (u1 - u0) * b
        ctx.beginPath()
        ctx.moveTo(...at(y0, l))
        ctx.lineTo(...at(y0, rr))
        ctx.lineTo(...at(y1, rr))
        ctx.lineTo(...at(y1, l))
        ctx.fill()
      }
      if (r % 2) {
        ctx.fillStyle = stripeColor
        quad(-0.84, 0, 0.84, 1.02)
      }
      if (u0 < -0.01) continue
      ctx.fillStyle = 'rgba(30,35,60,.55)'
      for (const side of [-0.92, 0.92]) {
        const [hx, hy] = at((u0 + u1) / 2, side)
        ctx.beginPath()
        ctx.arc(hx, hy, 2.4, 0, PI * 2)
        ctx.fill()
      }
      if (r < 1) continue
      ctx.fillStyle = inkColor
      if (r === 1) quad(-0.72, 0.2, 0.05, 0.8)
      else {
        const n = (r * 37) % 17
        ctx.globalAlpha *= 0.75
        quad(-0.72, 0.34, -0.72 + 0.3 + n * 0.014, 0.66)
        quad(-0.02, 0.34, 0.16 + (n % 5) * 0.02, 0.66)
        ctx.globalAlpha /= 0.75
        quad(0.36, 0.24, 0.42 + (((r * 29) % 13) / 13) * 0.34, 0.76)
      }
    }
    /* light falls off towards the edges, and follows the swing */
    const lit = clamp(x[N - 1] / 90, -0.4, 0.4)
    const g = ctx.createLinearGradient(cx - width / 2, 0, cx + width / 2, 0)
    g.addColorStop(0, `rgba(20,25,60,${0.16 + lit * 0.3})`)
    g.addColorStop(0.35, 'rgba(255,255,255,.12)')
    g.addColorStop(1, `rgba(20,25,60,${0.16 - lit * 0.3})`)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, width + SIDE * 2, h)
    const top = ctx.createLinearGradient(0, SLOT, 0, SLOT + 16)
    top.addColorStop(0, 'rgba(10,12,40,.5)')
    top.addColorStop(1, 'rgba(10,12,40,0)')
    ctx.fillStyle = top
    if (!done) ctx.fillRect(0, 0, width + SIDE * 2, SLOT + 16)
    ctx.restore()

    /* the slot it comes out of, with a lamp that blinks while printing */
    ctx.globalAlpha = done ? clamp(1 - out * 3, 0, 1) : 1
    ctx.beginPath()
    ctx.roundRect(cx - width / 2 - 12, 0, width + 24, SLOT + 3, 6)
    ctx.fillStyle = '#2b3042'
    ctx.fill()
    ctx.strokeStyle = 'rgba(255,255,255,.22)'
    ctx.lineWidth = 1
    ctx.stroke()
    ctx.fillStyle = 'rgba(0,0,0,.6)'
    ctx.fillRect(cx - width / 2 - 2, SLOT - 2, width + 4, 3)
    ctx.fillStyle = reduced || sin(t * 9) > -0.2 || !feeding ? '#5dffa0' : '#1d7a48'
    ctx.beginPath()
    ctx.arc(cx + width / 2 + 5, SLOT / 2, 2, 0, PI * 2)
    ctx.fill()

    ctx.fillStyle = paperColor
    if (s.bits.length > 24) s.bits.length = 24
    s.bits = s.bits.filter((b) => {
      b[2] *= 1 - dt * 2
      b[3] = min(110, b[3] + 500 * dt)
      b[0] += (b[2] + sin(b[1] * 0.09 + b[5]) * 40) * dt
      b[1] += b[3] * dt
      ctx.globalAlpha = clamp((h - b[1]) / 30, 0, 1)
      ctx.fillRect(b[0], b[1], b[4], b[4] * 0.8)
      return b[1] < h
    })
    ctx.globalAlpha = 1
    return !reduced && busy
  }

  const press = (px: number, py: number) => {
    const long = s.len + s.pull
    const u = (py - SLOT) / long
    if (u < 0 || py > SLOT + long + 12) return false
    const i = clamp(Math.round(u * (N - 1)), 1, N - 1)
    if (hypot(max(0, abs(px - cx - s.x[i]) - width / 2)) > 8) return false
    s.held = true
    s.at = clamp(u, 0.15, 1)
    s.gx = px - s.x[i]
    s.gy = py - s.pull
    return true
  }
  const poke = (dir: number) => {
    for (let i = 1; i < N; i++) s.vx[i] += dir * 420 * (i / N)
    if (!dir) s.dpull += 900
  }

  return (
    <div className={className} style={{ textAlign: 'center', ...style }}>
      <div style={{ position: 'relative', zIndex: 2 }}>{children}</div>
      {on && (
        <Loader draw={draw} press={press} poke={poke} done={done} tail={0.65} play={enabled} w={width} h={length + SLOT} bleed={[0, SIDE, BELOW, SIDE]} label={label} value={v}>
          {result}
        </Loader>
      )}
    </div>
  )
}
