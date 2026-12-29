import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, TAU, clamp, pick, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'

export interface SparklerHeadingTraceProps extends AnticProps {
  /** Your heading. Anything you put after it is something for the sparks to bounce on. */
  children: ReactNode
  /** Seconds the sparkler takes to burn the whole heading by itself. Default 7. */
  duration?: number
  /** Colour of the glowing outline. */
  color?: string
  /** Spark colours. */
  sparkColors?: string[]
  /** How many sparks fly, 1 is normal. */
  sparks?: number
  /** Opacity of the heading until it has been lit, 0 to 1. Default 0.35. */
  dim?: number
  /** Start burning on its own. Otherwise it waits to be picked up. Default true. */
  auto?: boolean
  /** Change this value to put it out and start again. */
  resetKey?: unknown
  /** Called when the whole heading is alight. */
  onComplete?: () => void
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
interface Letter {
  char: string
  font: string
  x: number
  y: number
}

const PAD = 64 // canvas reach on every side
const MAX_SPARKS = 320
/** The same colour, see-through. Plain `transparent` would fade through grey. */
const clear = (c: string) => (/^#[\da-f]{6}$/i.test(c) ? c + '00' : 'transparent')
const { cos, sin, min, max, hypot } = Math

/** Finds the outline of every letter in `el` as dots, in the order a hand would trace them. */
function outline(el: Element, ox: number, oy: number) {
  const pts: number[] = [] // x, y pairs
  const letters: Letter[] = []
  const c = document.createElement('canvas')
  const g = c.getContext('2d', { willReadFrequently: true })
  if (!g) return { pts, letters }
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  while (walk.nextNode() && letters.length < 60) {
    const node = walk.currentNode
    const css = getComputedStyle(node.parentElement!)
    const font = `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`
    let i = 0
    for (const raw of node.textContent ?? '') {
      range.setStart(node, i)
      range.setEnd(node, (i += raw.length))
      const r = range.getBoundingClientRect()
      if (!raw.trim() || !r.width) continue
      const char = css.textTransform === 'uppercase' ? raw.toUpperCase() : raw
      const w = (c.width = Math.ceil(r.width) + 24)
      const h = (c.height = Math.ceil(r.height) + 8)
      g.font = font
      const m = g.measureText(char)
      const base = (r.height - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 + m.fontBoundingBoxAscent
      g.fillText(char, 12, base + 4)
      letters.push({ char, font, x: r.left - ox, y: r.top - oy + base })
      const d = g.getImageData(0, 0, w, h).data
      const ink = (x: number, y: number) => d[(y * w + x) * 4 + 3] > 120
      const edge: number[] = []
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          if (ink(x, y) && !(ink(x - 1, y) && ink(x + 1, y) && ink(x, y - 1) && ink(x, y + 1))) edge.push(x, y)
        }
      }
      // always step to the closest dot that is left
      let x = 0
      let y = h
      while (edge.length) {
        let best = 0
        let near = 1e9
        for (let k = 0; k < edge.length; k += 2) {
          const q = (edge[k] - x) ** 2 + (edge[k + 1] - y) ** 2
          if (q < near) {
            near = q
            best = k
          }
        }
        x = edge[best]
        y = edge[best + 1]
        const ly = edge.pop()!
        const lx = edge.pop()!
        if (best < edge.length) {
          edge[best] = lx
          edge[best + 1] = ly
        }
        pts.push(x - 12 + r.left - ox + 0.5, y - 4 + r.top - oy + 0.5)
      }
    }
  }
  return { pts, letters }
}

/**
 * A lit sparkler burns its way round the letters of your heading and sets
 * them glowing. Hold the mouse down to take it and write with it yourself;
 * light every letter and the whole heading flares up.
 */
export function SparklerHeadingTrace({
  children,
  duration = 7,
  color = '#ffc24d',
  sparkColors = ['#fff6d8', '#ffd166', '#ff9d3c'],
  sparks = 1,
  dim = 0.35,
  auto = true,
  resetKey,
  onComplete,
  className,
  style,
  ...schedule
}: SparklerHeadingTraceProps) {
  const enabled = useEnabled(schedule)
  const host = useRef<HTMLDivElement | null>(null)
  const s = useRef({
    key: '',
    text: '' as string | null,
    pts: [] as number[],
    letters: [] as Letter[],
    /** How hot each dot is: 0 unlit, 1 just caught, settling at 0.4. */
    heat: new Float32Array(0),
    left: 0,
    /** Where the sparkler is along the outline when it runs by itself. */
    i: 0,
    x: 0,
    y: 0,
    held: false,
    running: true,
    flare: 0,
    list: [] as Spark[],
    owe: 0,
    reset: resetKey,
  }).current

  const restart = () => {
    s.heat.fill(0)
    s.left = s.heat.length
    s.i = s.flare = 0
    s.running = true
  }
  const text = () => host.current?.firstElementChild as HTMLElement | null

  const draw = ({ ctx, w, h, dt, t, pointer, reduced }: Frame) => {
    const el = text()
    if (!el || !host.current || el.tagName === 'CANVAS') return false
    const key = `${w}|${el.textContent}|${getComputedStyle(el).fontSize}`
    if (key !== s.key) {
      // a resize or a late font must not put out a heading that is already alight
      const lit = s.heat.length > 0 && !s.left && s.text === el.textContent
      s.key = key
      s.text = el.textContent
      const r = host.current.getBoundingClientRect()
      Object.assign(s, outline(el, r.left - PAD, r.top - PAD))
      s.heat = new Float32Array(s.pts.length / 2)
      restart()
      s.running = auto && !lit
      if (lit) {
        s.heat.fill(0.4)
        s.left = 0
      }
      s.x = s.pts[0] ?? PAD
      s.y = s.pts[1] ?? PAD
    }
    const { pts, heat, list } = s
    const n = heat.length
    ctx.clearRect(0, 0, w, h)
    ctx.lineCap = ctx.lineJoin = 'round'
    if (reduced) {
      heat.fill(0.4)
      s.left = 0
      s.running = false
    }

    /* move the sparkler */
    const qx = s.x
    const qy = s.y
    const lit = s.held || (s.running && s.left > 0)
    const touch = (i: number) => {
      if (heat[i]) return
      heat[i] = 1
      s.left--
    }
    if (s.held) {
      s.x = clamp(pointer.x, 4, w - 4)
      s.y = clamp(pointer.y, 4, h - 4)
      const dx = s.x - qx
      const dy = s.y - qy
      const len = dx * dx + dy * dy || 1
      for (let i = 0; i < n; i++) {
        // light everything along the stretch it just covered
        const k = clamp(((pts[i * 2] - qx) * dx + (pts[i * 2 + 1] - qy) * dy) / len, 0, 1)
        if (hypot(pts[i * 2] - qx - dx * k, pts[i * 2 + 1] - qy - dy * k) < 13) touch(i)
      }
      if (!pointer.down) s.held = false
    } else if (lit) {
      let go = (n / max(0.5, duration)) * dt + 0.5
      while (go-- > 0 && s.i < n) {
        while (s.i < n && heat[s.i]) s.i++
        if (s.i < n) touch(s.i)
      }
      const j = min(s.i, n - 1)
      const ease = 1 - Math.exp(-28 * dt)
      s.x += (pts[j * 2] - s.x) * ease
      s.y += (pts[j * 2 + 1] - s.y) * ease
    }
    const spark = (x: number, y: number, v: number, life: number) => {
      if (list.length >= MAX_SPARKS) return
      const a = rand(0, TAU)
      const q = v * rand(0.3, 1)
      const f = life * rand(0.5, 1)
      list.push({ x, y, vx: cos(a) * q, vy: sin(a) * q - v * 0.25, life: f, full: f, color: pick(sparkColors.length ? sparkColors : ['#fff']) })
    }
    if (n && !s.left && s.running) {
      // the last dot caught: the whole heading goes up
      s.running = false
      s.flare = 1
      for (let i = 0; i < 230; i++) {
        const j = (rand() * n) | 0
        spark(pts[j * 2], pts[j * 2 + 1], 330, 1.3)
      }
      onComplete?.()
    }
    s.flare = max(0, s.flare - dt / 1.6)
    el.style.opacity = String(s.left ? dim + (1 - dim) * 0.25 * (1 - s.left / n) : 1 - (1 - dim) * s.flare * 0.5)

    /* the outline: a soft halo, then the line, then white where it has just caught */
    ctx.globalCompositeOperation = 'lighter'
    let hot = false
    const trace = (floor: number) => {
      ctx.beginPath()
      for (let i = 0; i < n; i++) {
        if (heat[i] <= floor) continue
        const x = pts[i * 2]
        const y = pts[i * 2 + 1]
        const joined = i && heat[i - 1] > floor && hypot(x - pts[i * 2 - 2], y - pts[i * 2 - 1]) < 4
        if (!joined) ctx.moveTo(x, y)
        ctx.lineTo(x + 0.01, y)
      }
    }
    const beat = s.flare * 0.5
    trace(0)
    ctx.strokeStyle = color
    for (const wide of [16, 8]) {
      ctx.globalAlpha = 0.09 + beat * 0.14
      ctx.lineWidth = wide * (1 + s.flare * 0.8)
      ctx.stroke()
    }
    ctx.globalAlpha = 0.95
    ctx.lineWidth = 1.7
    ctx.stroke()
    for (const [floor, width, alpha] of [
      [0.45, 5, 0.35],
      [0.7, 2.6, 0.8],
    ]) {
      trace(floor)
      ctx.strokeStyle = floor > 0.5 ? '#fff' : color
      ctx.globalAlpha = alpha
      ctx.lineWidth = width
      ctx.stroke()
    }
    for (let i = 0; i < n; i++) {
      if (heat[i] <= 0.401) continue
      heat[i] = max(0.4, heat[i] - dt * 0.55)
      hot = true
    }
    if (s.flare) {
      ctx.globalAlpha = s.flare ** 2
      ctx.fillStyle = '#fff3d0'
      ctx.textAlign = 'left'
      for (const l of s.letters) {
        ctx.font = l.font
        ctx.fillText(l.char, l.x, l.y)
      }
    }

    /* sparks: they fall and bounce on whatever follows the heading */
    if (lit) {
      for (s.owe += dt * 150 * sparks; s.owe >= 1; s.owe--) spark(s.x, s.y, 260, 0.9)
    }
    const box = ctx.canvas.getBoundingClientRect()
    const floors = list.length ? [...host.current.children].slice(1, -1).map((e) => e.getBoundingClientRect()) : []
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i]
      p.life -= dt
      if (p.life <= 0) {
        list[i] = list[list.length - 1]
        list.pop()
        continue
      }
      const oy = p.y
      p.vy += 620 * dt
      p.vx *= 1 - 1.2 * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      for (const f of floors) {
        const y = f.top - box.top
        if (oy <= y && p.y > y && p.x > f.left - box.left && p.x < f.right - box.left) {
          p.y = y
          p.vy *= -0.55
          if (p.vy < -90) p.life = min(p.full, p.life + 0.15)
        }
      }
      const k = p.life / p.full
      const edge = clamp(min(p.x, w - p.x, p.y, h - p.y) / 16, 0, 1)
      ctx.strokeStyle = p.color
      ctx.globalAlpha = min(1, k * 2) * edge
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(p.x, p.y)
      ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03)
      ctx.stroke()
    }

    /* the sparkler itself: a wire, its grey coating, and the crackling tip */
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = reduced ? 0 : 1
    const lean = 0.5 + sin(t * 2.3) * 0.05
    const lx = sin(lean)
    const ly = cos(lean)
    ctx.beginPath()
    ctx.moveTo(s.x, s.y)
    ctx.lineTo(s.x + lx * 84, s.y + ly * 84)
    ctx.strokeStyle = '#8b919e'
    ctx.lineWidth = 1.8
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(s.x, s.y)
    ctx.lineTo(s.x + lx * 46, s.y + ly * 46)
    ctx.strokeStyle = '#5b5f69'
    ctx.lineWidth = 4.4
    ctx.stroke()
    if (lit && !reduced) {
      ctx.globalCompositeOperation = 'lighter'
      const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, 34)
      g.addColorStop(0, '#fff')
      g.addColorStop(0.2, color)
      g.addColorStop(1, clear(color))
      ctx.globalAlpha = rand(0.6, 0.85)
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(s.x, s.y, 34, 0, TAU)
      ctx.fill()
      // needles that split into little stars at the end
      ctx.beginPath()
      for (let i = 0; i < 15; i++) {
        const a = rand(0, TAU)
        const r = rand(10, 38)
        const x = s.x + cos(a) * r
        const y = s.y + sin(a) * r
        ctx.moveTo(s.x + cos(a) * 5, s.y + sin(a) * 5)
        ctx.lineTo(x, y)
        for (let k = -1; k < 2; k++) {
          ctx.moveTo(x, y)
          ctx.lineTo(x + cos(a + k * 0.9) * 6, y + sin(a + k * 0.9) * 6)
        }
      }
      ctx.strokeStyle = '#fff1c4'
      ctx.globalAlpha = 0.9
      ctx.lineWidth = 1
      ctx.stroke()
      ctx.globalCompositeOperation = 'source-over'
    }
    ctx.globalAlpha = 1
    return !reduced && (lit || hot || s.flare > 0 || list.length > 0)
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)

  useEffect(() => {
    if (s.reset === resetKey) return
    s.reset = resetKey
    restart()
    wake()
  }, [resetKey])

  useEffect(() => {
    if (!enabled) return
    const grab = (e: MouseEvent | TouchEvent) => {
      if ('button' in e && e.button) return
      const r = text()?.getBoundingClientRect()
      const c = ref.current?.getBoundingClientRect()
      if (!c) return
      const p = 'touches' in e ? e.touches[0] : e
      if (!r || p.clientX < r.left - 24 || p.clientX > r.right + 24 || p.clientY < r.top - 16 || p.clientY > r.bottom + 10) return
      if ((e.target as Element).closest('a,button')) return
      e.preventDefault()
      if (!s.left) restart()
      s.running = s.held = true
      s.i = 0
      s.x = p.clientX - c.left
      s.y = p.clientY - c.top
      wake()
    }
    window.addEventListener('mousedown', grab)
    window.addEventListener('touchstart', grab, { passive: false })
    const fonts = () => {
      s.key = '' // a web font arrived: the letters have a new shape
      wake()
    }
    document.fonts?.addEventListener('loadingdone', fonts)
    const el = text()
    return () => {
      window.removeEventListener('mousedown', grab)
      window.removeEventListener('touchstart', grab)
      document.fonts?.removeEventListener('loadingdone', fonts)
      s.held = false
      s.key = s.text = ''
      s.list.length = 0
      if (el) el.style.opacity = ''
    }
  }, [enabled])

  return (
    <AnticHost canvasRef={ref} hostRef={host} bleed={PAD} className={className} style={style}>
      {children}
    </AnticHost>
  )
}
