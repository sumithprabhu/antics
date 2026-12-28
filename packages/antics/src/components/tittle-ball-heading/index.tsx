import { useEffect, useRef, type CSSProperties } from 'react'
import { AnticHost, TAU, clamp, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'

export interface TittleBallHeadingProps extends AnticProps {
  /** The heading. Every dot on an i or j and every full stop becomes a ball. */
  text?: string
  /** Tag to render. Default `'h2'`. */
  as?: 'h1' | 'h2' | 'h3' | 'p' | 'span'
  /** Colours of the balls, in turn. */
  colors?: string[]
  /** Size of the balls compared with the printed dots. Default 1.35. */
  ballSize?: number
  /** Bounciness, 0 to 1. Default 0.72. */
  bounce?: number
  /** Pull of gravity, px/s². Default 1500. */
  gravity?: number
  /** Seconds a loose dot plays about before it hops back. Default 4. */
  returnAfter?: number
  className?: string
  style?: CSSProperties
}

interface Glyph {
  ch: string
  x: number
  base: number
  w: number
  /** Springy dip when a ball lands on it. */
  dy: number
  vy: number
}
interface Ball {
  hx: number
  hy: number
  r: number
  home: Glyph
  x: number
  y: number
  vx: number
  vy: number
  a: number
  mode: 'home' | 'held' | 'loose' | 'hop'
  t: number
  /** Let go inside a letter: falls in front of the text until it is clear. */
  ghost: boolean
  fx: number
  fy: number
}

const TOP = 170
const SIDE = 60
const BELOW = 60
const DOTLESS: Record<string, string> = { i: 'ı', j: 'ȷ' }
/** Persian letters join, so a run of them, with their marks and joiners, is one glyph. */
const GLYPHS = /(?:(?=\p{L})\p{Script_Extensions=Arabic}[\p{M}\u200c\u200d]*)+|./gsu
const hypot = Math.hypot

/**
 * The dots in your heading are loose balls. Grab one and throw it: it bounces
 * and rolls along the tops of the letters, drops into the gaps, and after a
 * while hops back onto its i.
 */
export function TittleBallHeading({
  text = 'Tiny things, big joy.',
  as: Tag = 'h2',
  colors = ['#ff5c4d', '#ffc233', '#37c98b', '#4d9dff'],
  ballSize = 1.35,
  bounce = 0.72,
  gravity = 1500,
  returnAfter = 4,
  className,
  style,
  ...schedule
}: TittleBallHeadingProps) {
  const enabled = useEnabled(schedule)
  const real = useRef<HTMLSpanElement | null>(null)
  const s = useRef({
    glyphs: [] as Glyph[],
    balls: [] as Ball[],
    /** Height of the ink at each px, one row per line of text. */
    lines: [] as { base: number; top: Float32Array }[],
    font: '',
    key: '',
    was: false,
    held: null as Ball | null,
    cursor: '',
  }).current

  const hit = (x: number, y: number) =>
    s.balls.find((b) => b.mode !== 'held' && hypot(x - b.x, y - b.y) < Math.max(b.r + 8, 17))

  const measure = (canvas: HTMLCanvasElement, w: number, h: number) => {
    const el = real.current
    const node = el?.firstChild
    s.glyphs = []
    s.balls = []
    s.lines = []
    s.held = null
    if (!el || !node) return
    const css = getComputedStyle(el)
    s.font = `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`
    const size = parseFloat(css.fontSize)
    const pic = document.createElement('canvas')
    pic.width = Math.ceil(w)
    pic.height = Math.ceil(h)
    const c = pic.getContext('2d', { willReadFrequently: true })!
    c.font = s.font
    const f = c.measureText('x')
    /** Rows of ink for one letter, to find the dot at the top of it. */
    const dot = (ch: string) => {
      c.clearRect(0, 0, w, h)
      const x0 = 20
      c.fillText(ch, x0, size * 1.1)
      const rows = Math.min(pic.height, Math.ceil(size * 1.6))
      const { data } = c.getImageData(0, 0, Math.min(pic.width, Math.ceil(size + 40)), rows)
      const cols = data.length / 4 / rows
      let l = 1e4
      let r = 0
      let t = 0
      let b = 0
      for (let y = 0; y < rows; y++) {
        let ink = false
        for (let x = 0; x < cols; x++) {
          if (data[(y * cols + x) * 4 + 3] < 110) continue
          ink = true
          l = Math.min(l, x)
          r = Math.max(r, x + 1)
        }
        if (ink) {
          t ||= y
          b = y + 1
        } else if (t) break
      }
      return { x: (l + r) / 2 - x0, y: (t + b) / 2 - size * 1.1, r: Math.max(2, (r - l + b - t) / 4) }
    }
    const at = canvas.getBoundingClientRect()
    const range = document.createRange()
    let i = 0
    const bases: number[] = []
    for (const ch of text.match(GLYPHS) ?? []) {
      range.setStart(node, i)
      range.setEnd(node, (i += ch.length))
      const b = range.getBoundingClientRect()
      if (!b.width || !ch.trim()) continue
      const base = b.top - at.top + (b.height + f.fontBoundingBoxAscent - f.fontBoundingBoxDescent) / 2
      const g: Glyph = { ch: DOTLESS[ch] ?? (ch === '.' ? '' : ch), x: b.left - at.left, base, w: b.width, dy: 0, vy: 0 }
      s.glyphs.push(g)
      if (!bases.some((o) => Math.abs(o - base) < 4)) bases.push(base)
      if (g.ch !== ch && s.balls.length < 24) {
        const d = dot(ch)
        const r = d.r * ballSize
        const hx = g.x + d.x
        const hy = base + d.y - (ch === '.' ? r - d.r : (r - d.r) * 0.8)
        s.balls.push({ hx, hy, r, home: g, x: hx, y: hy, vx: 0, vy: 0, a: 0, mode: 'home', t: 0, ghost: false, fx: 0, fy: 0 })
      }
    }
    for (const base of bases) {
      c.clearRect(0, 0, w, h)
      for (const g of s.glyphs) if (Math.abs(g.base - base) < 4) c.fillText(g.ch, g.x, base)
      const { data } = c.getImageData(0, 0, pic.width, pic.height)
      const top = new Float32Array(pic.width).fill(1e5)
      for (let x = 0; x < pic.width; x++) {
        for (let y = 0; y < base; y++) {
          if (data[(y * pic.width + x) * 4 + 3] > 110) {
            top[x] = y
            break
          }
        }
      }
      s.lines.push({ base, top })
    }
  }

  /** Nearest bit of letter to a ball. Letters count as solid below their tops. */
  const touch = (b: Ball) => {
    let best = 1e9
    let nx = 0
    let ny = -1
    for (const line of s.lines) {
      const { base } = line
      for (let x = Math.max(0, Math.floor(b.x - b.r)); x <= b.x + b.r; x++) {
        const top = line.top[x]
        if (!(top < 1e4) || b.y > base + b.r) continue
        const ex = b.x - x - 0.5
        const y = clamp(b.y, top, base)
        const ey = b.y - y
        const d = hypot(ex, ey)
        if (d < best) {
          best = d
          nx = d > 0.6 ? ex / d : 0
          ny = d > 0.6 ? ey / d : -1
        }
      }
    }
    return best < b.r ? { lap: b.r - best, nx, ny } : null
  }

  const draw = ({ ctx, canvas, w, h, dt, pointer, reduced }: Frame) => {
    const el = real.current
    if (!el) return false
    el.style.color = ''
    const css = getComputedStyle(el)
    const ink = css.color
    const key = [text, w, h, ballSize, css.fontSize, css.fontFamily, css.fontWeight].join()
    if (key !== s.key) {
      s.key = key
      measure(canvas, w, h)
    }
    el.style.color = 'transparent' // the canvas draws the letters; the real ones can still be selected
    const { balls, glyphs } = s

    const pressed = pointer.down && !s.was
    s.was = pointer.down
    const hot = s.held ?? (pointer.inside ? hit(pointer.x, pointer.y) : undefined)
    if (pressed && hot) {
      s.held = hot
      hot.mode = 'held'
    }
    const want = s.held ? 'grabbing' : hot ? 'grab' : ''
    if (want !== s.cursor) document.documentElement.style.cursor = s.cursor = want

    let busy = false
    if (s.held) {
      const b = s.held
      busy = true
      const px = clamp(pointer.x, b.r, w - b.r)
      const py = clamp(pointer.y, b.r, h - b.r)
      b.a += (px - b.x) / b.r
      b.x = px
      b.y = py
      if (!pointer.down) {
        s.held = null
        b.vx = clamp(pointer.vx, -1000, 1000)
        b.vy = clamp(pointer.vy, -900, 700)
        b.mode = 'loose'
        b.t = 0
        b.ghost = !!touch(b)
        if (reduced) {
          b.x = b.hx
          b.y = b.hy
          b.mode = 'home'
        }
      }
    }

    const steps = Math.max(1, Math.ceil(dt / 0.006))
    const q = dt / steps
    for (const b of balls) {
      if (b.mode === 'loose') {
        busy = true
        b.t += dt
        for (let n = 0; n < steps; n++) {
          b.vy += gravity * q
          b.x += b.vx * q
          b.y += b.vy * q
          b.a += (b.vx * q) / b.r
          if (b.x < b.r || b.x > w - b.r) {
            b.x = clamp(b.x, b.r, w - b.r)
            b.vx *= -bounce
          }
          if (b.y < b.r) {
            b.y = b.r
            b.vy = Math.abs(b.vy) * 0.4
          }
          const c = touch(b)
          if (!c) b.ghost = false
          else if (!b.ghost) {
            b.x += c.nx * c.lap
            b.y += c.ny * c.lap
            const into = b.vx * c.nx + b.vy * c.ny
            if (into < 0) {
              const e = into < -70 ? bounce : 0
              b.vx -= (1 + e) * into * c.nx
              b.vy -= (1 + e) * into * c.ny
              b.vx *= 0.995
              if (into < -90) {
                const g = glyphs.find((o) => o.ch && b.x >= o.x && b.x <= o.x + o.w)
                if (g) g.vy += Math.min(260, -into * 0.45)
              }
            }
          }
          for (const o of balls) {
            // knock another dot loose, or bounce off it
            if (o === b || o.mode === 'held' || o.mode === 'hop') continue
            const ex = o.x - b.x
            const ey = o.y - b.y
            const d = hypot(ex, ey) || 1
            const lap = b.r + o.r - d
            if (lap <= 0) continue
            const push = (b.vx - o.vx) * (ex / d) + (b.vy - o.vy) * (ey / d)
            b.x -= (ex / d) * lap
            b.y -= (ey / d) * lap
            if (push <= 0) continue
            b.vx -= push * (ex / d) * 0.9
            b.vy -= push * (ey / d) * 0.9
            if (o.mode === 'home' && push < 160) continue
            if (o.mode === 'home') o.t = 0
            o.mode = 'loose'
            o.vx += push * (ex / d) * 0.9
            o.vy += push * (ey / d) * 0.9 - 60
          }
        }
        if (b.t > returnAfter || b.y > h + b.r * 2) {
          b.mode = 'hop'
          b.t = 0
          b.fx = b.x
          b.fy = Math.min(b.y, h)
        }
      } else if (b.mode === 'hop') {
        busy = true
        b.t = Math.min(1, b.t + dt * 1.5)
        const u = b.t
        const peak = Math.max(20, Math.min(b.fy, b.hy) - 70)
        // up, over and down onto its own letter
        b.x = b.fx + (b.hx - b.fx) * u
        b.y = (1 - u) ** 2 * b.fy + 2 * u * (1 - u) * (2 * peak - (b.fy + b.hy) / 2) + u * u * b.hy
        b.a *= 0.94
        if (u >= 1) {
          b.mode = 'home'
          b.x = b.hx
          b.y = b.hy
          b.a = 0
          b.home.vy = 210
        }
      } else if (b.mode === 'home') {
        // a dot at home rides on its letter, and stirs when you come close
        if (b === hot && !reduced && Math.abs(b.home.dy) + Math.abs(b.home.vy) < 1) b.home.vy = -70
        b.y = b.hy + b.home.dy * 1.6
      }
    }

    ctx.clearRect(0, 0, w, h)
    ctx.font = s.font
    ctx.fillStyle = ink
    for (const g of glyphs) {
      g.vy += (-g.dy * 420 - g.vy * 15) * dt
      g.dy = reduced ? 0 : g.dy + g.vy * dt
      if (Math.abs(g.dy) + Math.abs(g.vy) / 20 > 0.05) busy = true
      else g.dy = g.vy = 0
      ctx.fillText(g.ch, g.x, g.base + g.dy)
    }
    balls.forEach((b, i) => {
      ctx.save()
      ctx.globalAlpha = clamp((h - b.y) / 30, 0, 1)
      ctx.translate(b.x, b.y)
      ctx.beginPath()
      ctx.arc(0, 0, b.r, 0, TAU)
      ctx.fillStyle = colors[i % colors.length] ?? ink
      ctx.fill()
      ctx.clip()
      // a pale stripe shows it rolling
      ctx.save()
      ctx.rotate(b.a)
      ctx.fillStyle = 'rgba(255,255,255,.55)'
      ctx.fillRect(-b.r, -b.r * 0.16, b.r * 2, b.r * 0.32)
      ctx.restore()
      const g = ctx.createRadialGradient(-b.r * 0.4, -b.r * 0.45, 0, 0, 0, b.r * 1.15)
      g.addColorStop(0, 'rgba(255,255,255,.85)')
      g.addColorStop(0.3, 'rgba(255,255,255,.1)')
      g.addColorStop(0.65, 'rgba(0,0,0,0)')
      g.addColorStop(1, 'rgba(0,0,0,.42)')
      ctx.fillStyle = g
      ctx.fillRect(-b.r, -b.r, b.r * 2, b.r * 2)
      ctx.restore()
    })
    return busy && !reduced ? undefined : !!s.held
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)

  useEffect(() => {
    if (!enabled) return
    let live = true
    // web fonts change every measurement
    document.fonts?.ready.then(() => {
      if (!live) return
      s.key = ''
      wake()
    })
    // keep a press on a dot from selecting text or scrolling the page
    const guard = (e: MouseEvent | TouchEvent) => {
      const p = 'touches' in e ? e.touches[0] : e
      const r = ref.current!.getBoundingClientRect()
      if (hit(p.clientX - r.left, p.clientY - r.top)) e.preventDefault()
    }
    window.addEventListener('mousedown', guard)
    window.addEventListener('touchstart', guard, { passive: false })
    return () => {
      live = false
      window.removeEventListener('mousedown', guard)
      window.removeEventListener('touchstart', guard)
      if (s.cursor) document.documentElement.style.cursor = s.cursor = ''
      s.held = null
      s.key = ''
      if (real.current) real.current.style.color = ''
    }
  }, [enabled])

  return (
    <AnticHost canvasRef={ref} bleed={[TOP, SIDE, BELOW, SIDE]} className={className} style={style}>
      <Tag style={{ margin: 0, font: 'inherit', letterSpacing: 'inherit' }}>
        <span ref={real}>{text}</span>
      </Tag>
    </AnticHost>
  )
}
