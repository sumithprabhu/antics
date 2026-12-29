import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, TAU, clamp, pick, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'

export interface KeystrokeFireworkShowProps extends AnticProps {
  /** An input, a textarea, or a box with one inside. */
  children: ReactNode
  /** Burst colours. */
  colors?: string[]
  /** Burst into the shape of the letter just typed. Password fields never do. Default true. */
  letters?: boolean
  /** How high the show reaches above the field, in px. Default 210. */
  height?: number
  /** Size of the bursts, 1 is normal. */
  burstSize?: number
  /** Shells in the finale that Enter sets off. Default 14. */
  finale?: number
  /** Mortar tubes standing on the top edge. Default 5. */
  tubes?: number
  /** Tube colour. */
  tubeColor?: string
  className?: string
  style?: CSSProperties
}

interface Shell {
  x: number
  tx: number
  ty: number
  tube: number
  /** Seconds since launch; negative while it waits its turn. */
  t: number
  size: number
  char: string
  /** Place in the sky for a letter. */
  col: number
  row: boolean
  color: string
}
interface Star {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  full: number
  /** Letter stars hang still for a while before they fall. */
  hang: number
  color: string
}

const SIDE = 30
const BELOW = 10
const MAX_STARS = 700
const MAX_SHELLS = 40
const DRAG = 4
const LETTER = 72 // size of a letter in the sky, px
const { cos, sin, min, max, sqrt } = Math

/** Points spread over the shape of one character, centred on 0,0 and about 1 unit tall. */
const shapes = new Map<string, number[]>()
function glyph(char: string) {
  let pts = shapes.get(char)
  if (pts) return pts
  pts = []
  const N = 48
  const c = document.createElement('canvas')
  c.width = c.height = N
  const g = c.getContext('2d', { willReadFrequently: true })
  if (g) {
    g.font = `900 ${N * 0.82}px system-ui,sans-serif`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(char, N / 2, N / 2 + 2)
    const d = g.getImageData(0, 0, N, N).data
    for (let y = 0; y < N; y += 3) {
      for (let x = (y % 2) * 1.5; x < N; x += 3) {
        if (d[(y * N + (x | 0)) * 4 + 3] > 130) pts.push(x / N - 0.5, y / N - 0.5)
      }
    }
  }
  if (shapes.size > 90) shapes.clear()
  shapes.set(char, pts)
  return pts
}

/**
 * A row of mortars stands on your text field. Every key fires a shell that
 * bursts into the letter you typed, faster typing makes bigger bursts, and
 * Enter sets off the finale.
 */
export function KeystrokeFireworkShow({
  children,
  colors = ['#ff5d73', '#ffd166', '#5ce1e6', '#b388ff', '#7ee081'],
  letters = true,
  height = 210,
  burstSize = 1,
  finale = 14,
  tubes = 5,
  tubeColor = '#c0392b',
  className,
  style,
  ...schedule
}: KeystrokeFireworkShowProps) {
  const enabled = useEnabled(schedule)
  const host = useRef<HTMLDivElement | null>(null)
  const s = useRef({
    shells: [] as Shell[],
    stars: [] as Star[],
    /** Recoil of each tube, 1 just after it fires. */
    kick: [] as number[],
    turn: 0,
    /** Where the next letter goes in the sky. */
    col: 0,
    row: false,
    w: 400,
    typed: 0,
    speed: 0,
    still: 0,
  }).current
  const paint = colors.length ? colors : ['#fff']
  const n = clamp(Math.round(tubes), 1, 12)
  const tubeX = (i: number, w: number) => w / 2 + (i - (n - 1) / 2) * min(30, (w - SIDE * 2 - 30) / n)

  const fire = (char: string, size: number, wait = 0, tube = s.turn++ % n) => {
    if (s.shells.length >= MAX_SHELLS) return
    s.shells.push({ x: 0, tx: -1, ty: 0, tube, t: -wait, size, char, col: s.col, row: s.row, color: pick(paint) })
    if (char && (s.col += LETTER * burstSize * 0.8) > s.w - SIDE * 2 - 74) {
      s.col = 0
      s.row = !s.row
    }
    wake()
  }

  const burst = (k: Shell, reach: number) => {
    const add = (vx: number, vy: number, life: number, hang: number, color: string) => {
      if (s.stars.length < MAX_STARS) s.stars.push({ x: k.x, y: k.ty, vx, vy, life, full: life, hang, color })
    }
    const pts = k.char ? glyph(k.char) : []
    if (pts.length) {
      // drag stops each star exactly where its bit of the letter is
      const v = LETTER * burstSize * (0.9 + 0.3 * k.size) * DRAG
      for (let i = 0; i < pts.length; i += 2) add(pts[i] * v, pts[i + 1] * v, rand(1.25, 1.7), 0.75, i % 10 ? k.color : '#ffffff')
      return
    }
    const other = pick(paint)
    for (let i = 0; i < 46 + 24 * k.size; i++) {
      const a = rand(0, TAU)
      const core = i % 3 === 0
      const v = reach * DRAG * sqrt(1 - rand() ** 2) * (core ? 0.45 : 1)
      add(cos(a) * v, sin(a) * v, rand(0.8, 1.4), 0, core ? other : k.color)
    }
  }

  const draw = ({ ctx, w, h, dt, reduced }: Frame) => {
    const top = height
    s.w = w
    if (w <= SIDE * 2) return
    ctx.clearRect(0, 0, w, h)
    ctx.lineCap = 'round'

    /* shells on the way up */
    ctx.globalCompositeOperation = 'lighter'
    for (let i = s.shells.length - 1; i >= 0; i--) {
      const k = s.shells[i]
      const reach = min(32 + 24 * k.size, height * 0.26) * burstSize
      if (k.tx < 0) {
        k.x = tubeX(k.tube, w)
        const pad = SIDE + reach * 0.7
        // letters march across the sky in rows, so you can read the word
        k.tx = clamp(k.char ? SIDE + 34 + k.col : k.x + rand(-0.36, 0.36) * w, pad, max(pad, w - pad))
        k.ty = k.char ? height * (k.row ? 0.55 : 0.25) : rand(min(reach + 8, height * 0.5), height * 0.52)
      }
      const before = k.t
      k.t += reduced ? 9 : dt
      if (k.t < 0) continue
      if (before <= 0) s.kick[k.tube] = 1
      const u = min(1, k.t / 0.5)
      const e = 1 - (1 - u) ** 2
      const x0 = tubeX(k.tube, w)
      const x = x0 + (k.tx - x0) * e
      const y = top - 26 + (k.ty - top + 26) * e
      if (u === 1) {
        k.x = k.tx
        burst(k, reach)
        s.shells.splice(i, 1)
        continue
      }
      const back = 1 - (1 - max(0, u - 0.12)) ** 2
      ctx.beginPath()
      ctx.moveTo(x0 + (k.tx - x0) * back, top - 26 + (k.ty - top + 26) * back)
      ctx.lineTo(x, y)
      ctx.strokeStyle = k.color
      ctx.globalAlpha = 0.35
      ctx.lineWidth = 6
      ctx.stroke()
      ctx.strokeStyle = '#fff3cf'
      ctx.globalAlpha = 1
      ctx.lineWidth = 2
      ctx.stroke()
    }

    /* stars */
    for (let i = s.stars.length - 1; i >= 0; i--) {
      const p = s.stars[i]
      if (reduced) {
        if (p.vx || p.vy) {
          p.x += p.vx / DRAG
          p.y += p.vy / DRAG
          p.vx = p.vy = 0
        }
      } else {
        p.life -= dt
        p.hang -= dt
        const drag = Math.exp(-DRAG * dt)
        p.vx *= drag
        p.vy = p.vy * drag + (p.hang > 0 ? 0 : 190 * dt)
        p.x += p.vx * dt
        p.y += p.vy * dt
      }
      if (p.life <= 0) {
        s.stars[i] = s.stars[s.stars.length - 1]
        s.stars.pop()
        continue
      }
      const k = p.life / p.full
      const edge = clamp(min(p.x, w - p.x, p.y, top + 4 - p.y) / 14, 0, 1)
      const flick = k < 0.45 && Math.random() < 0.3 ? 0.3 : 1
      ctx.strokeStyle = p.color
      ctx.beginPath()
      ctx.moveTo(p.x - p.vx * 0.05, p.y - p.vy * 0.05)
      ctx.lineTo(p.x, p.y + 0.01)
      ctx.globalAlpha = min(1, k * 2) * 0.24 * edge
      ctx.lineWidth = 7.5
      ctx.stroke()
      ctx.globalAlpha = min(1, k * 2.4) * flick * edge
      ctx.lineWidth = 2.7
      ctx.stroke()
    }
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = 1

    /* the mortars */
    let kicking = false
    for (let i = 0; i < n; i++) {
      const k = (s.kick[i] = reduced ? 0 : max(0, (s.kick[i] || 0) - dt * 5))
      if (k) kicking = true
      const x = tubeX(i, w)
      const y = top + k * 5
      const g = ctx.createLinearGradient(x - 9, 0, x + 9, 0)
      g.addColorStop(0, 'rgba(0,0,0,.25)')
      g.addColorStop(0.3, 'rgba(255,255,255,.3)')
      g.addColorStop(1, 'rgba(0,0,0,.5)')
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, 0, w, top) // it recoils behind the edge, not over the field
      ctx.clip()
      for (const fill of [tubeColor, g]) {
        ctx.fillStyle = fill
        ctx.fillRect(x - 8, y - 27, 16, 30)
        ctx.fillRect(x - 11, y - 5, 22, 8)
      }
      ctx.fillStyle = paint[i % paint.length]
      ctx.fillRect(x - 8, y - 19, 16, 4)
      ctx.fillStyle = '#15110f'
      ctx.beginPath()
      ctx.ellipse(x, y - 27, 8, 2.8, 0, 0, TAU)
      ctx.fill()
      ctx.restore()
      if (k > 0.3) {
        ctx.fillStyle = '#ffe2a0'
        ctx.globalAlpha = k
        ctx.beginPath()
        ctx.ellipse(x, y - 34, 7 * k, 13 * k, 0, 0, TAU)
        ctx.fill()
        ctx.globalAlpha = 1
      }
    }

    if (reduced && s.stars.length) {
      clearTimeout(s.still)
      s.still = window.setTimeout(() => {
        s.stars.length = 0
        wake()
      }, 1200)
    }
    return !reduced && (kicking || s.shells.length + s.stars.length > 0)
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)

  const live = useRef({ fire, letters, finale })
  live.current = { fire, letters, finale }

  useEffect(() => {
    const el = host.current
    if (!el || !enabled) return
    const onInput = (e: Event) => {
      const { data, inputType = '' } = e as InputEvent
      if (inputType.startsWith('delete')) return
      const now = performance.now()
      // quick typing swells the bursts, a pause shrinks them again
      s.speed = clamp(s.speed * 0.6 + (now - s.typed < 170 ? 0.5 : now - s.typed < 320 ? 0.3 : 0), 0, 1.2)
      if (now - s.typed > 2200) {
        s.col = 0 // a new word
        s.row = false
      }
      s.typed = now
      const char = [...(data ?? '')].pop()?.trim() ?? ''
      if (!char) s.col += LETTER / 3 // a space
      const secret = (e.target as HTMLInputElement).type === 'password'
      live.current.fire(live.current.letters && !secret ? char.toUpperCase() : '', 0.5 + s.speed)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.isComposing || e.repeat || !(e.target as Element).matches('input,textarea,[contenteditable]')) return
      for (let i = 0; i < live.current.finale; i++) live.current.fire('', rand(0.9, 1.9), i * 0.09 + (i > live.current.finale * 0.6 ? 0.35 : 0))
    }
    // a click on a tube fires it too
    const onPress = (e: MouseEvent) => {
      if (e.button) return
      const r = ref.current?.getBoundingClientRect()
      if (!r) return
      const x = e.clientX - r.left
      const y = e.clientY - r.top
      if (y < height - 32 || y > height + 2) return
      for (let i = 0; i < n; i++) {
        if (Math.abs(x - tubeX(i, r.width)) > 13) continue
        e.preventDefault()
        live.current.fire('', 1.3, 0, i)
      }
    }
    el.addEventListener('input', onInput)
    el.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onPress)
    return () => {
      el.removeEventListener('input', onInput)
      el.removeEventListener('keydown', onKey)
      window.removeEventListener('mousedown', onPress)
    }
  }, [enabled, height, n])

  useEffect(
    () => () => {
      clearTimeout(s.still)
      s.stars.length = s.shells.length = 0
    },
    [enabled],
  )

  return (
    <AnticHost canvasRef={ref} hostRef={host} bleed={[height, SIDE, BELOW, SIDE]} className={className} style={style}>
      {children}
    </AnticHost>
  )
}
