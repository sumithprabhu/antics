import { useEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { AnticHost, clamp, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'
import { isCovered } from '../../core/press'

export interface TideWashFooterProps extends AnticProps {
  /** Your footer. The beach is laid out above it. */
  children?: ReactNode
  /** Height of the beach in px. Default 190. */
  height?: number
  /** Seconds between waves. Default 9. */
  every?: number
  /** Change this number to send a big wave now. */
  wave?: number
  /** How many shells lie about. Default 6. */
  shells?: number
  /** Width of the line your finger draws, in px. Default 13. */
  finger?: number
  /** Sand colour. Default `"#ecc98f"`. */
  sand?: string
  /** Sea colour. Default `"#19a7c9"`. */
  sea?: string
  /** Shell colours, picked at random. */
  shellColors?: string[]
  className?: string
  style?: CSSProperties
}

interface Shell {
  x: number
  y: number
  a: number
  size: number
  kind: number
  tint: number
  /** Thrown into the sea: seconds since the splash, otherwise -1. */
  sunk: number
  /** Already moved by the wave that is running. */
  washed: boolean
}

const { min, max, hypot, sin, cos, PI, exp } = Math
const SHELLS = ['#ff9c8a', '#fff1df', '#f7b0cf', '#ffc46b']

/**
 * A strip of beach above your footer. Draw in the wet sand with the cursor and
 * a wave comes and washes it smooth. Shells can be picked up, moved and thrown
 * into the sea, and every wave leaves them somewhere else. Click the water for
 * a big one.
 */
export function TideWashFooter({
  children,
  height = 190,
  every = 9,
  wave,
  shells = 6,
  finger = 13,
  sand = '#ecc98f',
  sea = '#19a7c9',
  shellColors = SHELLS,
  className,
  style,
  ...schedule
}: TideWashFooterProps) {
  const enabled = useEnabled(schedule)
  const s = useRef({
    /** Marks in the sand live on their own bitmap, so the sea can wipe them. */
    marks: null as HTMLCanvasElement | null,
    list: [] as Shell[],
    /** Seconds into the wave, and how far up it goes (0..1). */
    t: 4,
    strong: 0.7,
    wet: 0,
    last: wave,
    held: null as Shell | null,
    was: false,
    lx: -1,
    ly: 0,
    w: 0,
    /** Shoreline of the last frame, sampled every 8 px. */
    edge: [] as number[],
  }).current

  const shell = (w: number): Shell => ({ x: rand(26, w - 26), y: rand(0.2, 0.66) * height, a: rand(0, 6), size: rand(10, 15), kind: (rand() * 3) | 0, tint: rand(0, 99) | 0, sunk: -1, washed: false })
  const near = (x: number, y: number) => s.list.find((o) => o.sunk < 0 && hypot(x - o.x, y - o.y) < o.size + 7)
  const shore = (x: number) => s.edge[clamp(Math.round(x / 8), 0, s.edge.length - 1)] ?? height

  const draw = ({ ctx, w, dt, t, pointer: p, reduced }: Frame) => {
    if (w < 60) return false
    if (!s.marks || s.w !== w || s.marks.height !== height) {
      s.marks = document.createElement('canvas')
      s.marks.width = w
      s.marks.height = height
      // the shells keep their share of the beach
      for (const o of s.list) [o.x, o.y] = [clamp((o.x * w) / s.w, 20, w - 20), min(o.y, height * 0.7)]
      s.w = w
      // someone has already drawn a heart
      const m = s.marks.getContext('2d')!
      const k = height * 0.15
      let [hx, hy] = [0, 0]
      for (let a = 0; a <= PI * 2 + 0.1; a += 0.14) {
        const x = w * 0.27 + k * 1.05 * sin(a) ** 3 * 1.1
        const y = height * 0.38 - (k * (13 * cos(a) - 5 * cos(2 * a) - 2 * cos(3 * a) - cos(4 * a))) / 14
        if (a) groove(m, hx, hy, x, y, finger)
        ;[hx, hy] = [x, y]
      }
    }
    while (s.list.length > shells) s.list.pop()
    while (s.list.length < shells) s.list.push(shell(w))
    const m = s.marks.getContext('2d')!

    const inside = p.x >= 0 && p.x <= w && p.y >= 4 && p.y <= height
    if (wave !== s.last) {
      s.last = wave
      s.t = 0
      s.strong = 1
    }
    if (p.down && !s.was && inside) {
      s.held = near(p.x, p.y) ?? null
      if (!s.held && p.y > shore(p.x) + 4) {
        s.t = 0
        s.strong = 1
      }
    }
    if (!p.down && s.held) {
      if (s.held.y > shore(s.held.x)) s.held.sunk = 0
      s.held = null
    }
    s.was = p.down
    if (s.held) {
      s.held.x = clamp(p.x, 10, w - 10)
      s.held.y = clamp(p.y, 12, height - 8)
    } else if (inside && s.lx >= 0 && p.y < shore(p.x) - 3 && hypot(p.x - s.lx, p.y - s.ly) < 260) {
      groove(m, s.lx, s.ly, p.x, p.y, finger)
    }
    s.lx = inside ? p.x : -1
    s.ly = p.y

    /* the wave: up fast, a pause, then a long slide back */
    if (!reduced) s.t += dt
    if (s.t > max(5.2, every)) {
      s.t = 0
      s.strong = rand(0.62, 0.9)
      for (const o of s.list) o.washed = false
    }
    if (reduced && s.t === 0) {
      m.clearRect(0, 0, w, height)
      s.t = 9
    }
    const up = s.t < 1.5 ? 1 - (1 - s.t / 1.5) ** 2.6 : s.t < 1.8 ? 1 : exp(-(((s.t - 1.8) / 1.6) ** 1.7))
    const rising = s.t < 1.65
    const low = height * 0.8
    const time = reduced ? 0 : t
    const reach = up * s.strong * height * 0.74
    s.edge.length = 0
    for (let x = 0; x <= w + 8; x += 8) {
      const swell = sin(x * 0.011 + s.strong * 40) * 0.13 + sin(x * 0.026 + s.strong * 90) * 0.06
      s.edge.push(low - reach * (1 + swell) + sin(x * 0.02 + time * 1.1) * 2.5 + sin(x * 0.055 - time * 1.7) * 1.3)
    }
    s.wet = rising ? max(s.wet, reach) : max(0, s.wet - dt * height * 0.05)

    const under = () => {
      ctx.beginPath()
      s.edge.forEach((y, i) => ctx.lineTo(i * 8, y))
      ctx.lineTo(w + 8, height)
      ctx.lineTo(0, height)
      ctx.closePath()
    }
    if (up > 0.02) {
      // water smooths the sand it covers
      m.save()
      m.globalCompositeOperation = 'destination-out'
      m.globalAlpha = rising ? 0.3 : 0.15
      m.beginPath()
      s.edge.forEach((y, i) => m.lineTo(i * 8, y + 6))
      m.lineTo(w + 8, height)
      m.lineTo(0, height)
      m.fill()
      m.restore()
    }

    /* ---- drawing ---- */
    ctx.clearRect(0, 0, w, height + 40)
    ctx.save()
    ctx.beginPath() // the top of the beach is a soft uneven line
    ctx.moveTo(0, height)
    for (let x = 0; x <= w + 8; x += 8) ctx.lineTo(x, 7 + sin(x * 0.018) * 3.5 + sin(x * 0.047) * 1.6)
    ctx.lineTo(w + 8, height)
    ctx.clip()
    ctx.fillStyle = sand
    ctx.fillRect(0, 0, w, height)
    ctx.fillStyle = 'rgba(130,80,20,.22)'
    for (let i = 0; i < w / 4; i++) ctx.fillRect((i * 97.3) % w, (i * 61.7) % height, 1.4, 1.4)
    // damp sand, darkest at the water
    const damp = ctx.createLinearGradient(0, low - s.wet - 14, 0, height)
    damp.addColorStop(0, 'rgba(110,65,25,0)')
    damp.addColorStop(min(0.3, 14 / (height * 0.2 + s.wet)), 'rgba(110,65,25,.24)')
    damp.addColorStop(1, 'rgba(90,60,35,.5)')
    ctx.fillStyle = damp
    ctx.fillRect(0, 0, w, height)
    // a lit lip on the near side of every furrow, a shaded one on the far side
    ctx.globalAlpha = 0.78
    ctx.shadowColor = 'rgba(255,246,220,.95)'
    ctx.shadowOffsetY = 4
    ctx.drawImage(s.marks, 0, 0)
    ctx.shadowColor = 'rgba(80,42,10,.8)'
    ctx.shadowOffsetY = -3
    ctx.globalAlpha = 0.5
    ctx.drawImage(s.marks, 0, 0)
    ctx.shadowColor = 'transparent'
    ctx.globalAlpha = 1

    for (const o of s.list) {
      if (o.sunk >= 0) {
        o.sunk += reduced ? 9 : dt
        const u = o.sunk / 0.7
        if (u < 1) continue
        if (up < 0.1 || reduced) continue // the next wave brings another
        if (!rising || s.t < 0.5) continue
        Object.assign(o, shell(w), { washed: true, y: shore(o.x) + 20 })
      }
      const wet = o.y - shore(o.x)
      if (!reduced && o !== s.held && wet > 0) {
        // carried along: up with the wave, back a little as it drains
        if (rising) o.y -= min(wet, 120 * dt)
        else if (!o.washed && o.y < height * (0.28 + (o.tint % 10) * 0.045)) {
          o.y += 85 * dt
          o.x = clamp(o.x + sin(o.tint) * 46 * dt, 18, w - 18)
          o.a += sin(o.tint) * dt * 1.6
        }
      }
      if (o !== s.held) paint(ctx, o, shellColors[o.tint % (shellColors.length || 1)] ?? SHELLS[0], false)
    }

    /* the sea */
    under()
    ctx.globalAlpha = 0.74
    ctx.fillStyle = sea
    ctx.fill()
    ctx.globalAlpha = 1
    const depth = ctx.createLinearGradient(0, low - reach, 0, height)
    depth.addColorStop(0, 'rgba(255,255,255,.42)')
    depth.addColorStop(0.35, 'rgba(255,255,255,.08)')
    depth.addColorStop(1, 'rgba(0,30,80,.42)')
    ctx.fillStyle = depth
    ctx.fill()
    ctx.save()
    ctx.clip()
    ctx.strokeStyle = 'rgba(255,255,255,.3)'
    ctx.lineWidth = 2
    for (let i = 1; i < 5; i++) {
      ctx.beginPath()
      s.edge.forEach((y, k) => ctx.lineTo(k * 8, y + (height - y) * i * 0.2 + sin(k * 0.5 + i * 2 + time * 1.3) * 3))
      ctx.setLineDash([34 + i * 9, 46 - i * 5])
      ctx.stroke()
    }
    ctx.restore()
    // foam along the front, with a lace of bubbles behind it
    ctx.fillStyle = '#fff'
    ctx.beginPath()
    s.edge.forEach((y, i) => {
      for (let k = 0; k < 3; k++) {
        const r = (3.6 - k) * (0.75 + 0.5 * sin(i * 1.7 + k * 2.4)) * (0.65 + up * 0.75)
        const x = i * 8 + k * 3
        const fy = y + k * (3 + up * 9) + sin(i * 2.3 + k + time * 2) * 1.6
        if (r < 0.6) continue
        ctx.moveTo(x + r, fy)
        ctx.arc(x, fy, r, 0, 7)
      }
    })
    ctx.fill()
    for (const o of s.list) {
      const u = o.sunk / 0.7
      if (u < 0 || u >= 1) continue
      ctx.strokeStyle = `rgba(255,255,255,${1 - u})`
      ctx.lineWidth = 2.5
      for (const k of [1, 0.55]) {
        ctx.beginPath()
        ctx.ellipse(o.x, o.y, 44 * u * k, 20 * u * k, 0, 0, 7)
        ctx.stroke()
      }
      ctx.fillStyle = `rgba(255,255,255,${1 - u})`
      for (let i = 0; i < 9; i++) {
        const a = PI + (i / 8) * PI
        ctx.beginPath()
        ctx.arc(o.x + cos(a) * 46 * u, o.y + sin(a) * 60 * u + 90 * u * u, 3 * (1 - u) + 1, 0, 7)
        ctx.fill()
      }
    }
    ctx.restore()
    if (s.held) paint(ctx, s.held, shellColors[s.held.tint % (shellColors.length || 1)] ?? SHELLS[0], true)
    return !reduced
  }

  const { ref } = useAnticCanvas(draw, enabled)
  useGrab(ref, enabled, (x, y) => {
    if (s.held) return 'grabbing'
    if (x < 0 || x > s.w || y < 4 || y > height) return false
    return near(x, y) ? 'grab' : y > shore(x) + 4 ? 'pointer' : 'crosshair'
  })

  return (
    <AnticHost canvasRef={ref} className={className} style={{ paddingTop: enabled ? height : 0, touchAction: enabled ? 'pan-y' : undefined, ...style }}>
      {children}
    </AnticHost>
  )
}

/** One stretch of furrow. Light and shade are added when the bitmap is drawn. */
function groove(m: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, wide: number) {
  m.lineCap = 'round'
  m.strokeStyle = '#b07a3f'
  m.lineWidth = wide
  m.beginPath()
  m.moveTo(x0, y0)
  m.lineTo(x1, y1)
  m.stroke()
}

/** Scallop, starfish or a cockle seen from the side. */
function paint(ctx: CanvasRenderingContext2D, o: Shell, color: string, held: boolean) {
  const k = o.size * (held ? 1.25 : 1)
  ctx.save()
  ctx.translate(o.x, o.y)
  ctx.fillStyle = 'rgba(70,35,10,.35)'
  ctx.beginPath()
  ctx.ellipse(2, k * (held ? 1.5 : 0.62), k * 0.95, k * 0.4, 0, 0, 7)
  ctx.fill()
  ctx.rotate(o.a)
  ctx.lineJoin = 'round'
  ctx.beginPath()
  if (o.kind === 1) {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * PI * 2
      const r = k * (i % 2 ? 0.46 : 1.08)
      ctx.lineTo(cos(a) * r, sin(a) * r)
    }
  } else {
    const n = o.kind ? 5 : 7
    ctx.moveTo(-k * 0.24, k * 0.72)
    for (let i = 0; i <= n; i++) {
      const a = PI * 1.08 + (i / n) * PI * 0.84
      ctx.quadraticCurveTo(cos(a - 0.17) * k * 1.12, sin(a - 0.17) * k * 1.12, cos(a) * k, sin(a) * k * 0.94)
    }
    ctx.lineTo(k * 0.24, k * 0.72)
    ctx.lineTo(k * 0.34, k * 0.9)
    ctx.lineTo(-k * 0.34, k * 0.9)
  }
  ctx.closePath()
  ctx.fillStyle = ctx.strokeStyle = color
  ctx.lineWidth = o.kind === 1 ? k * 0.36 : 1
  ctx.stroke()
  ctx.fill()
  const g = ctx.createRadialGradient(-k * 0.35, -k * 0.4, 0, 0, 0, k * 1.2)
  g.addColorStop(0, 'rgba(255,255,255,.65)')
  g.addColorStop(0.5, 'rgba(255,255,255,0)')
  g.addColorStop(1, 'rgba(120,40,20,.42)')
  ctx.fillStyle = g
  ctx.fill()
  ctx.strokeStyle = ctx.fillStyle = 'rgba(120,45,25,.4)'
  ctx.lineWidth = 1.1
  if (o.kind === 1) {
    for (let i = 0; i < 15; i++) {
      const a = ((i % 5) / 5) * PI * 2
      const r = k * (0.2 + ((i / 5) | 0) * 0.28)
      ctx.fillRect(cos(a) * r - 0.8, sin(a) * r - 0.8, 1.7, 1.7)
    }
  } else {
    ctx.beginPath()
    for (let i = 1; i < 6; i++) {
      const a = PI * 1.08 + (i / 6) * PI * 0.84
      ctx.moveTo(0, k * 0.68)
      ctx.lineTo(cos(a) * k * 0.9, sin(a) * k * 0.86)
    }
    ctx.stroke()
  }
  ctx.restore()
}

/** Cursor and touch manners: a press on the toy must not select text, and holding a piece of it must not scroll the page. */
function useGrab(
  ref: RefObject<HTMLCanvasElement | null>,
  on: boolean,
  hit: (x: number, y: number) => string | false | undefined,
) {
  const latest = useRef(hit)
  latest.current = hit
  useEffect(() => {
    if (!on) return
    const root = document.documentElement.style
    let shown = ''
    const at = (p: MouseEvent | Touch) => {
      const r = ref.current!.getBoundingClientRect()
      return latest.current(p.clientX - r.left, p.clientY - r.top) || ''
    }
    const press = (e: MouseEvent | TouchEvent) => {
      if (isCovered(e, ref.current)) return
      // a finger still scrolls the page, unless it lands on something to pick up
      if ('touches' in e ? /^grab/.test(at(e.touches[0])) : at(e)) e.preventDefault()
    }
    const move = (e: PointerEvent) => {
      const c = at(e)
      if (c !== shown) root.cursor = shown = c
    }
    addEventListener('mousedown', press)
    addEventListener('touchstart', press, { passive: false })
    addEventListener('pointermove', move)
    return () => {
      removeEventListener('mousedown', press)
      removeEventListener('touchstart', press)
      removeEventListener('pointermove', move)
      if (shown) root.cursor = ''
    }
  }, [on])
}
