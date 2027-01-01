import { useEffect, useRef, type CSSProperties } from 'react'
import { AnticHost, clamp, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'

export interface RubberSheetImageProps extends AnticProps {
  /** Image URL. */
  src: string
  alt: string
  /** How floppy the rubber is: low is a tight drum, high is jelly. Default 1. */
  wobble?: number
  /** How far it stretches before it slips out of your fingers, in px. Default 220. */
  stretch?: number
  /** Size of the pinch, in px. Default 70. */
  grip?: number
  /** Strength of the light on folds, 0 to 1. Default 0.6. */
  shade?: number
  /** It slipped or was let go. `pull` is how far it was stretched, in px. */
  onSnap?: (pull: number) => void
  className?: string
  style?: CSSProperties
}

interface Grab {
  /** Where on the resting picture it is held. */
  gx: number
  gy: number
  x: number
  y: number
}

const BLEED = 110
const NX = 18

/**
 * An image made of rubber. Pinch it anywhere and pull: it stretches towards
 * you, folds catch the light, and it twangs back with ripples when you let go
 * or pull too far. Two fingers can stretch it in two directions.
 */
export function RubberSheetImage({
  src,
  alt,
  wobble = 1,
  stretch = 220,
  grip = 70,
  shade = 0.6,
  onSnap,
  className,
  style,
  ...schedule
}: RubberSheetImageProps) {
  const enabled = useEnabled(schedule)
  const img = useRef<HTMLImageElement | null>(null)
  const onSnapRef = useRef(onSnap)
  onSnapRef.current = onSnap
  const s = useRef({ grabs: new Map<number, Grab>(), ny: 0, x: new Float32Array(0), y: new Float32Array(0), vx: new Float32Array(0), vy: new Float32Array(0) }).current

  const draw = ({ ctx, w, h, dt, reduced }: Frame) => {
    ctx.clearRect(0, 0, w, h)
    const el = img.current
    if (!el) return false
    const iw = w - BLEED * 2
    const ih = h - BLEED * 2
    if (!el.complete || !el.naturalWidth || iw < 8 || ih < 8) return false
    const ny = clamp(Math.round((NX * ih) / iw), 6, 22)
    const row = NX + 1
    if (s.ny !== ny) {
      s.ny = ny
      const n = row * (ny + 1)
      s.x = new Float32Array(n)
      s.y = new Float32Array(n)
      s.vx = new Float32Array(n)
      s.vy = new Float32Array(n)
    }
    const { x, y, vx, vy } = s // displacement of every knot of the mesh, and its speed
    const cw = iw / NX
    const ch = ih / ny

    /* pull towards the fingers */
    for (const [id, g] of s.grabs) {
      let dx = g.x - g.gx
      let dy = g.y - g.gy
      const pull = Math.hypot(dx, dy)
      if (pull > stretch) {
        s.grabs.delete(id)
        onSnapRef.current?.(pull)
        continue
      }
      // it gets stiffer the further it goes
      const soft = 1 - 0.22 * (pull / stretch)
      dx *= soft
      dy *= soft
      const wide = grip + pull * 0.32
      for (let i = 0; i < x.length; i++) {
        const ex = (i % row) * cw - g.gx
        const ey = ((i / row) | 0) * ch - g.gy
        const k = Math.exp(-(ex * ex + ey * ey) / (wide * wide))
        if (k < 0.004) continue
        const m = (reduced ? 1 : 0.55) * k
        x[i] += (dx * k - x[i]) * m
        y[i] += (dy * k - y[i]) * m
        vx[i] *= 1 - k
        vy[i] *= 1 - k
      }
    }
    /* the rest of the sheet: springs to its place and to its neighbours */
    let most = 0
    if (reduced && !s.grabs.size) {
      x.fill(0)
      y.fill(0)
    } else if (!reduced) {
      const steps = Math.ceil(Math.max(dt, 0.004) / 0.006) // bigger steps would blow up
      const q = Math.max(dt, 0.004) / steps
      const home = 420 / wobble
      const link = 4200
      const drag = Math.exp((-4.2 / Math.sqrt(wobble)) * q)
      for (let n = 0; n < steps; n++) {
        for (let j = 0; j <= ny; j++) {
          for (let i = 0; i <= NX; i++) {
            const k = j * row + i
            const l = i ? k - 1 : k
            const r = i < NX ? k + 1 : k
            const u = j ? k - row : k
            const d = j < ny ? k + row : k
            vx[k] = (vx[k] + ((x[l] + x[r] + x[u] + x[d] - 4 * x[k]) * link - x[k] * home) * q) * drag
            vy[k] = (vy[k] + ((y[l] + y[r] + y[u] + y[d] - 4 * y[k]) * link - y[k] * home) * q) * drag
          }
        }
        for (let k = 0; k < x.length; k++) {
          x[k] += vx[k] * q
          y[k] += vy[k] * q
        }
      }
    }
    for (let k = 0; k < x.length; k++) most = Math.max(most, Math.abs(x[k]), Math.abs(y[k]), Math.abs(vx[k]) / 30, Math.abs(vy[k]) / 30)
    if (most < 0.25 && !s.grabs.size) {
      x.fill(0)
      y.fill(0)
      vx.fill(0)
      vy.fill(0)
      el.style.opacity = ''
      return false
    }
    el.style.opacity = '0'

    /* paint the mesh, two triangles a cell. Folds are lit from the top left. */
    const sw = el.naturalWidth
    const sh = el.naturalHeight
    // like object-fit: cover
    const fit = Math.max(iw / sw, ih / sh)
    const ox = (iw - sw * fit) / 2
    const oy = (ih - sh * fit) / 2
    const px = (k: number) => BLEED + (k % row) * cw + x[k]
    const py = (k: number) => BLEED + ((k / row) | 0) * ch + y[k]
    const tri = (a: number, b: number, c: number, flip: number) => {
      const x0 = px(a)
      const y0 = py(a)
      const x1 = px(b)
      const y1 = py(b)
      const x2 = px(c)
      const y2 = py(c)
      // grow a little so no seams show
      const mx = (x0 + x1 + x2) / 3
      const my = (y0 + y1 + y2) / 3
      const g = (v: number, m: number) => v + Math.sign(v - m) * 0.6
      ctx.save()
      ctx.beginPath()
      ctx.moveTo(g(x0, mx), g(y0, my))
      ctx.lineTo(g(x1, mx), g(y1, my))
      ctx.lineTo(g(x2, mx), g(y2, my))
      ctx.closePath()
      ctx.clip()
      // a is the right angle; b lies along x and c along y
      const ux = ((x1 - x0) / cw) * flip
      const uy = ((y1 - y0) / cw) * flip
      const wx = ((x2 - x0) / ch) * flip
      const wy = ((y2 - y0) / ch) * flip
      const hx = (a % row) * cw
      const hy = ((a / row) | 0) * ch
      ctx.transform(ux, uy, wx, wy, x0 - ux * hx - wx * hy, y0 - uy * hx - wy * hy)
      ctx.drawImage(el, ox, oy, sw * fit, sh * fit)
      const slope = (x[b] - x[a] + (y[c] - y[a])) * flip
      const area = Math.abs(ux * wy - uy * wx)
      const light = clamp((slope / (cw + ch)) * 0.55 + (area - 1) * 0.08, -0.55, 0.45) * shade
      if (Math.abs(light) > 0.015) {
        ctx.fillStyle = light > 0 ? `rgba(255,255,255,${light})` : `rgba(0,0,20,${-light})`
        ctx.fillRect(hx - cw - 1, hy - ch - 1, cw * 2 + 2, ch * 2 + 2)
      }
      ctx.restore()
    }
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < NX; i++) {
        const k = j * row + i
        tri(k, k + 1, k + row, 1)
        tri(k + row + 1, k + row, k + 1, -1)
      }
    }
    return !reduced
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)

  useEffect(() => {
    const el = img.current
    if (!enabled || !el) return
    const where = (e: PointerEvent) => {
      const r = el.getBoundingClientRect()
      return { x: e.clientX - r.left, y: e.clientY - r.top }
    }
    const down = (e: PointerEvent) => {
      if (e.button) return
      const p = where(e)
      s.grabs.set(e.pointerId, { gx: p.x, gy: p.y, ...p })
      el.style.cursor = 'grabbing'
      wake()
    }
    const move = (e: PointerEvent) => {
      const g = s.grabs.get(e.pointerId)
      if (!g) return
      Object.assign(g, where(e))
      wake()
    }
    const up = (e: PointerEvent) => {
      const g = s.grabs.get(e.pointerId)
      el.style.cursor = 'grab'
      if (!g) return
      s.grabs.delete(e.pointerId)
      const pull = Math.hypot(g.x - g.gx, g.y - g.gy)
      if (pull > 4) onSnapRef.current?.(pull)
      else {
        // a tap flicks it
        for (let k = 0; k < s.x.length; k++) {
          const ex = ((k % (NX + 1)) * el.offsetWidth) / NX - g.gx
          const ey = (((k / (NX + 1)) | 0) * el.offsetHeight) / s.ny - g.gy
          const d = Math.hypot(ex, ey) + 1
          const push = 900 * Math.exp(-(((d - 34) / 26) ** 2))
          s.vx[k] += (ex / d) * push
          s.vy[k] += (ey / d) * push
        }
      }
      wake()
    }
    const stop = (e: Event) => e.preventDefault()
    el.style.cursor = 'grab'
    el.addEventListener('pointerdown', down)
    el.addEventListener('dragstart', stop)
    el.addEventListener('load', wake)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      el.style.cursor = el.style.opacity = ''
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('dragstart', stop)
      el.removeEventListener('load', wake)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      s.grabs.clear()
      s.ny = 0
    }
  }, [enabled])

  return (
    <AnticHost canvasRef={ref} bleed={BLEED} className={className} style={style}>
      <img
        ref={img}
        src={src || undefined}
        alt={alt}
        draggable={false}
        style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover', touchAction: enabled ? 'none' : undefined, userSelect: 'none', WebkitUserSelect: 'none' }}
      />
    </AnticHost>
  )
}
