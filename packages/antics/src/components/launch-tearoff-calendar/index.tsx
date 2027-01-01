import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, clamp, lerp, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'

export interface LaunchTearoffCalendarProps extends AnticProps {
  /** The last page, under all the others: put your launch or notify button here. */
  children?: ReactNode
  /** Days left, 1 to 60. One page each. Default 5. */
  days?: number
  /** A little teaser for each page, first page first. */
  teasers?: string[]
  /** Word in the coloured band. Default `"LAUNCH IN"`. */
  heading?: string
  /** Words under the number, for one day and for more. Default `["day", "days"]`. */
  unit?: [string, string]
  /** Called when a page comes off, with the days left on the page below. */
  onTear?: (left: number) => void
  /** Change this to put all the pages back. */
  resetKey?: string | number
  /** Page size in px. Default 210. */
  size?: number
  /** Band colour. Default `"#e63946"`. */
  color?: string
  /** Paper colour. Default `"#fffaf0"`. */
  paperColor?: string
  /** Ink colour. Default `"#23202b"`. */
  inkColor?: string
  className?: string
  style?: CSSProperties
}

const N = 8 // points along each side of a page
const B = 90
const TOP = 30

interface Sheet {
  day: number
  x: Float64Array
  y: Float64Array
  ox: Float64Array
  oy: Float64Array
  /** Which points of the top row still hold. */
  pin: boolean[]
  loose: boolean
  t: number
}

/**
 * A block calendar counting down to launch. Pull a page: the paper bends,
 * rips along the perforation and flies off, and the next number is under it.
 * Tear them all off and the last page is your button.
 */
export function LaunchTearoffCalendar({
  children,
  days = 5,
  teasers = [],
  heading = 'LAUNCH IN',
  unit = ['day', 'days'],
  onTear,
  resetKey,
  size = 210,
  color = '#e63946',
  paperColor = '#fffaf0',
  inkColor = '#23202b',
  className,
  style,
  ...schedule
}: LaunchTearoffCalendarProps) {
  const enabled = useEnabled(schedule)
  const requested = Math.max(0, Math.round(days))
  const total = clamp(requested, 0, 60)
  const [left, setLeft] = useState(total)
  const [shownLeft, setShownLeft] = useState(requested)
  const s = useRef({
    top: null as Sheet | null,
    fly: [] as Sheet[],
    held: null as Sheet | null,
    node: 0,
    gx: 0,
    gy: 0,
    auto: 0,
    rip: 0,
    bump: 0,
    art: new Map<number, HTMLCanvasElement>(),
    look: '',
    readColor: (c: string) => c,
  }).current

  const sheet = (day: number, x0: number, y0: number): Sheet => {
    const p: Sheet = { day, x: new Float64Array(N * N), y: new Float64Array(N * N), ox: new Float64Array(N * N), oy: new Float64Array(N * N), pin: Array(N).fill(true), loose: false, t: 0 }
    for (let i = 0; i < N * N; i++) {
      p.x[i] = p.ox[i] = x0 + ((i % N) / (N - 1)) * size
      p.y[i] = p.oy[i] = y0 + (((i / N) | 0) / (N - 1)) * size
    }
    return p
  }

  /** The printed page, drawn once per day and look. */
  const print = (day: number) => {
    const [main, paper, ink] = [color, paperColor, inkColor].map(s.readColor)
    const look = [size, main, paper, ink, heading, unit, teasers, total].join()
    if (s.look !== look) {
      s.look = look
      s.art.clear()
    }
    let c = s.art.get(day)
    if (c) return c
    c = document.createElement('canvas')
    c.width = c.height = size * 2
    const k = c.getContext('2d')!
    k.scale(size / 105, size / 105) // the page is drawn on a 210 by 210 grid
    k.fillStyle = paper
    k.fillRect(0, 0, 210, 210)
    k.fillStyle = main
    k.fillRect(0, 0, 210, 40)
    k.textAlign = 'center'
    k.textBaseline = 'middle'
    k.fillStyle = '#fff'
    k.font = '800 16px system-ui,sans-serif'
    k.fillText(heading, 105, 22, 190)
    k.fillStyle = ink
    k.font = `900 ${day > 9 ? 100 : 112}px system-ui,"Arial Black",sans-serif`
    k.fillText(String(day), 105, 101)
    k.font = '700 15px system-ui,sans-serif'
    k.fillText(day === 1 ? unit[0] : unit[1], 105, 157)
    const note = teasers[total - day]
    if (note) {
      k.fillStyle = main
      k.font = '600 13px system-ui,sans-serif'
      k.fillText(note, 105, 185, 194)
    }
    k.strokeStyle = 'rgba(0,0,0,.18)'
    k.strokeRect(0.5, 0.5, 209, 209)
    s.art.set(day, c)
    return c
  }

  const draw = ({ ctx, w, h, dt, pointer, reduced, readColor }: Frame) => {
    s.readColor = readColor
    const x0 = (w - size) / 2
    const y0 = B + TOP
    if (left < 1) s.top = null
    else if (!s.top || s.top.day !== left || (!s.held && Math.abs(s.top.x[N - 1] - s.top.x[0] - size) > size * 0.9)) s.top = sheet(left, x0, y0)
    const live = s.top
    const step = size / (N - 1)
    let busy = false

    if (s.auto && live) {
      // keyboard: the page is whipped off from its lower corner
      s.auto += dt
      busy = true
      if (reduced) for (let i = 0; i < N; i++) live.pin[i] = false
    }
    if (live && s.held === live) {
      // past a certain pull the perforation gives, and the rip runs along it from the side of your hand
      const col = s.node % N
      const dx = pointer.x + s.gx - x0 - col * step
      const dy = pointer.y + s.gy - y0 - ((s.node / N) | 0) * step
      if (Math.max(dy, -dy * 0.45) + Math.abs(dx) * 0.8 > 44) {
        s.rip += reduced ? N : dt / 0.016
        for (; s.rip >= 1; s.rip--) {
          const from = dx + (col / (N - 1) - 0.5) * 60 < 0 ? 0 : N - 1
          const c = from ? live.pin.lastIndexOf(true) : live.pin.indexOf(true)
          if (c >= 0) live.pin[c] = false
        }
      }
    }
    const n = reduced ? 1 : Math.ceil(dt * 120)
    const q = Math.min(dt, 0.05) / n || 0
    const run = (p: Sheet) => {
      const { x, y, ox, oy } = p
      for (let k = 0; k < n; k++) {
        const drag = Math.exp(-q * (p.loose ? 1.9 : 7))
        for (let i = 0; i < N * N; i++) {
          const vx = (x[i] - ox[i]) * drag
          const vy = (y[i] - oy[i]) * drag
          ox[i] = x[i]
          oy[i] = y[i]
          x[i] += clamp(vx, -26, 26) + (p.loose ? Math.sin(p.t * 7 + i * 0.12) * 460 * q * q : 0)
          y[i] += clamp(vy, -26, 26) + (p.loose ? 900 : 60) * q * q
        }
        if (s.held === p || (s.auto && p === live)) {
          const i = s.held ? s.node : N * N - 1
          const tx = s.held ? pointer.x + s.gx : x0 + size + s.auto * 260
          const ty = s.held ? pointer.y + s.gy : y0 + size - s.auto * 420
          x[i] = lerp(x[i], tx, 0.5)
          y[i] = lerp(y[i], ty, 0.5)
        }
        for (let it = 0; it < 9; it++) {
          for (let i = 0; i < N * N; i++) {
            const c = i % N
            if (c < N - 1) join(p, i, i + 1, step)
            if (i + N < N * N) join(p, i, i + N, step)
            if (c < N - 1 && i + N < N * N) {
              join(p, i, i + N + 1, step * 1.414)
              join(p, i + 1, i + N, step * 1.414)
            }
          }
          for (let c = 0; c < N; c++) {
            if (!p.pin[c]) continue
            const hx = x0 + c * step
            // the perforation gives where the paper strains the most, then the rip runs on
            const open = (c > 0 && !p.pin[c - 1]) || (c < N - 1 && !p.pin[c + 1])
            if (it === 8 && Math.hypot(x[c] - hx, y[c] - y0) > (open ? 1.5 : 3.6)) {
              p.pin[c] = false
              continue
            }
            x[c] = hx
            y[c] = y0
          }
        }
      }
    }
    if (live) {
      const wasStill = !s.held && !s.auto
      if (!wasStill || moving(live)) {
        run(live)
        busy = true
        // flat again: lie down exactly
        if (!s.held && !s.auto && !bent(live)) s.top = null
      }
      if (!live.pin.some(Boolean)) {
        live.loose = true
        s.fly.push(live)
        s.top = null
        s.auto = 0
        s.bump = 1
        setLeft(live.day - 1)
        setShownLeft((d) => Math.max(0, d - 1))
        onTear?.(Math.max(0, shownLeft - 1))
        busy = true
      }
    }
    for (const p of s.fly) {
      p.t += s.held === p ? 0 : dt
      if (!reduced) run(p)
      busy = true
    }
    s.fly = s.fly.filter((p) => !reduced && p.t < 1.9 && p.y[0] < h + size)
    if (s.fly.length > 4) s.fly.shift()
    s.bump = reduced ? 0 : s.bump * Math.exp(-dt * 9)
    if (s.bump > 0.02) busy = true

    /* paint */
    ctx.clearRect(0, 0, w, h)
    ctx.save()
    ctx.translate(0, Math.sin(s.bump * 9) * s.bump * 4)
    // backing board and the block of pages still to come
    ctx.shadowColor = 'rgba(0,0,0,.45)'
    ctx.shadowBlur = 22
    ctx.shadowOffsetY = 12
    ctx.fillStyle = '#4b2f22'
    ctx.beginPath()
    ctx.roundRect(x0 - 11, y0 - 24, size + 22, size + 40, 9)
    ctx.fill()
    ctx.shadowColor = 'transparent'
    const thick = Math.min(9, left - 1)
    for (let i = thick; i > 0; i--) {
      ctx.fillStyle = paperColor
      ctx.fillRect(x0 + i * 0.6, y0 + i * 1.1, size, size)
      ctx.strokeStyle = 'rgba(0,0,0,.28)'
      ctx.lineWidth = 0.7
      ctx.strokeRect(x0 + i * 0.6, y0 + i * 1.1, size, size)
    }
    if (left > 1) ctx.drawImage(print(left - 1), x0, y0, size, size)
    else {
      ctx.fillStyle = paperColor
      ctx.fillRect(x0, y0, size, size)
    }
    // a page being lifted throws a shadow on the one below
    if (live && bent(live)) {
      ctx.fillStyle = 'rgba(0,0,0,.16)'
      ctx.fillRect(x0, y0, size, size)
    }
    if (live) {
      if (bent(live)) cloth(ctx, live, print(live.day), paperColor)
      else ctx.drawImage(print(live.day), x0, y0, size, size)
    }
    // the metal clip over the perforation
    const g = ctx.createLinearGradient(0, y0 - 22, 0, y0 + 4)
    g.addColorStop(0, '#f6f8fc')
    g.addColorStop(0.5, '#a6b0c0')
    g.addColorStop(1, '#5f697c')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.roundRect(x0 - 5, y0 - 18, size + 10, 21, 5)
    ctx.fill()
    ctx.fillStyle = '#2c313d'
    for (const u of [0.18, 0.82]) {
      ctx.beginPath()
      ctx.arc(x0 + size * u, y0 - 8, 4, 0, 7)
      ctx.fill()
    }
    ctx.restore()
    for (const p of s.fly) {
      ctx.globalAlpha = clamp((1.9 - p.t) * 2.5, 0, 1)
      cloth(ctx, p, print(p.day), paperColor)
    }
    ctx.globalAlpha = 1
    return reduced ? !!s.held : busy
  }
  const { ref, wake } = useAnticCanvas(draw, enabled)

  useEffect(() => {
    setLeft(total)
    setShownLeft(requested)
    s.top = s.held = null
    s.fly = []
    s.auto = 0
    wake()
  }, [total, requested, resetKey, size])

  const box: CSSProperties = { position: 'absolute', left: '50%', top: TOP, width: size, height: size, marginLeft: -size / 2, boxSizing: 'border-box' }
  return (
    <AnticHost canvasRef={ref} bleed={B} className={className} style={{ width: '100%', height: size + TOP + 18, ...style }}>
      {left > 0 ? (
        enabled && (
          <button
            type="button"
            aria-label={`${heading} ${shownLeft} ${shownLeft === 1 ? unit[0] : unit[1]}. ${teasers[total - left] ?? ''} Tear off this page`}
            onPointerDown={(e) => {
              if (e.button || !s.top) return
              e.currentTarget.setPointerCapture(e.pointerId)
              const c = ref.current!.getBoundingClientRect()
              const x = e.clientX - c.left
              const y = e.clientY - c.top
              const p = s.top
              // take hold of the nearest point, but never the glued edge itself
              let best = 1e9
              for (let i = N * 2; i < N * N; i++) {
                const d = Math.hypot(p.x[i] - x, p.y[i] - y)
                if (d < best) {
                  best = d
                  s.node = i
                }
              }
              s.gx = p.x[s.node] - x
              s.gy = p.y[s.node] - y
              s.held = p
              wake()
            }}
            onLostPointerCapture={() => {
              s.held = null
              wake()
            }}
            onClick={(e) => {
              if (e.detail) return
              s.auto = 0.001
              wake()
            }}
            style={{ ...box, padding: 0, border: 0, background: 'none', cursor: 'grab', touchAction: 'none', zIndex: 2 }}
          />
        )
      ) : (
        <div style={{ ...box, zIndex: 2, padding: 18, display: 'grid', placeItems: 'center', placeContent: 'center', textAlign: 'center', color: inkColor }}>{children}</div>
      )}
    </AnticHost>
  )
}

const moving = (p: Sheet) => {
  let m = 0
  for (let i = 0; i < N * N; i += 3) m = Math.max(m, Math.abs(p.x[i] - p.ox[i]) + Math.abs(p.y[i] - p.oy[i]))
  return m > 0.02
}
/** Not lying flat on the block: it has to be drawn bent. */
const bent = (p: Sheet) => moving(p) || p.pin.includes(false)

/** Keep two points of a sheet no further apart than paper allows; it may fold closer. */
function join(p: Sheet, a: number, b: number, rest: number) {
  const dx = p.x[b] - p.x[a]
  const dy = p.y[b] - p.y[a]
  const d = Math.hypot(dx, dy) || 1
  const c = ((d - rest) / d) * (d > rest ? 0.5 : 0.12)
  p.x[a] += dx * c
  p.y[a] += dy * c
  p.x[b] -= dx * c
  p.y[b] -= dy * c
}

/** Draw a bent sheet: two textured triangles per cell, darker where it is squeezed. */
function cloth(ctx: CanvasRenderingContext2D, p: Sheet, art: HTMLCanvasElement, back: string) {
  const u = art.width / (N - 1)
  const tri = (a: number, b: number, c: number, ua: number, va: number, flip: number) => {
    const { x, y } = p
    // image axes: along the row and down the column, both starting at `a`
    const ex = ((x[b] - x[a]) * flip) / u
    const ey = ((y[b] - y[a]) * flip) / u
    const fx = ((x[c] - x[a]) * flip) / u
    const fy = ((y[c] - y[a]) * flip) / u
    const mx = (x[a] + x[b] + x[c]) / 3
    const my = (y[a] + y[b] + y[c]) / 3
    ctx.save()
    ctx.beginPath()
    for (const i of [a, b, c]) {
      // a hair bigger than it is, so no seams show
      const d = Math.hypot(x[i] - mx, y[i] - my) || 1
      ctx.lineTo(x[i] + ((x[i] - mx) / d) * 0.9, y[i] + ((y[i] - my) / d) * 0.9)
    }
    ctx.closePath()
    const area = (ex * fy - ey * fx) * u * u
    if (area < 0) {
      ctx.fillStyle = back
      ctx.fill()
      ctx.fillStyle = 'rgba(0,0,0,.12)'
      ctx.fill()
    } else {
      ctx.save()
      ctx.clip()
      ctx.transform(ex, ey, fx, fy, x[a] - ua * u * ex - va * u * fx, y[a] - ua * u * ey - va * u * fy)
      ctx.drawImage(art, 0, 0)
      ctx.restore()
    }
    const flat = Math.abs(area) / ((art.width / 2 / (N - 1)) ** 2)
    ctx.fillStyle = `rgba(0,0,0,${clamp((1 - flat) * 0.5, 0, 0.4).toFixed(3)})`
    ctx.fill()
    ctx.restore()
  }
  for (let r = 0; r < N - 1; r++)
    for (let c = 0; c < N - 1; c++) {
      const i = r * N + c
      tri(i, i + 1, i + N, c, r, 1)
      tri(i + N + 1, i + N, i + 1, c + 1, r + 1, -1)
    }
}
