import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, TAU, clamp, lerp, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'

export interface OfflinePageDoodleProps extends AnticProps {
  /** The stale page. It stays visible under the board, and its buttons and links keep working. */
  children?: ReactNode
  /** Is the page out of date? The board appears while this is true. Default `true`. */
  offline?: boolean
  /** Board colour. Default `"#24483c"`. */
  boardColor?: string
  /** How much of the old page the board hides, 0 to 1. Default 0.86. */
  cover?: number
  /** Chalk sticks on the ledge. */
  chalkColors?: string[]
  /** Chalk line width in px. Default 6. */
  size?: number
  /** Start with a little sun already drawn. Default `true`. */
  starter?: boolean
  /** Called when the eraser has wiped the board after coming back online. */
  onWiped?: () => void
  className?: string
  style?: CSSProperties
}

const LEDGE = 30
const CHALKS = ['#fdfdf5', '#ffd86b', '#ff9ab0', '#8fd3ff']

/**
 * The stale page turns into a chalkboard. Pick a chalk, draw on it, rub out
 * with the felt eraser. When the connection is back the eraser sweeps the
 * whole board clean and the fresh page is underneath.
 */
export function OfflinePageDoodle({
  children,
  offline = true,
  boardColor = '#24483c',
  cover = 0.86,
  chalkColors = CHALKS,
  size = 6,
  starter = true,
  onWiped,
  className,
  style,
  ...schedule
}: OfflinePageDoodleProps) {
  const enabled = useEnabled(schedule)
  const [board, setBoard] = useState(offline)
  const [tool, setTool] = useState(0) // -1 is the eraser
  const chalks = chalkColors.length ? chalkColors : CHALKS
  const ink = useRef<HTMLCanvasElement | null>(null)
  const s = useRef({
    w: 0,
    down: false,
    px: 0,
    py: 0,
    path: [] as number[], // points drawn since the last frame
    dust: [] as number[][], // x, y, vx, vy, life
    wipe: 0, // 0..1 while the eraser sweeps
    tone: '#fff',
    readColor: (c: string) => c,
  }).current
  const show = enabled && board

  const stroke = (x0: number, y0: number, x1: number, y1: number, color: string) => {
    const c = ink.current?.getContext('2d')
    if (!c) return
    const n = Math.max(1, Math.hypot(x1 - x0, y1 - y0) / 1.4)
    c.fillStyle = s.readColor(color)
    // chalk is a scatter of grains, denser in the middle
    for (let i = 0; i < n; i++) {
      const x = lerp(x0, x1, i / n)
      const y = lerp(y0, y1, i / n)
      for (let k = 0; k < 7; k++) {
        const a = rand(0, TAU)
        const r = Math.sqrt(Math.random()) * size * 0.5
        c.globalAlpha = rand(0.25, 0.8)
        c.fillRect(x + Math.cos(a) * r, y + Math.sin(a) * r, 1.2, 1.2)
      }
    }
    c.globalAlpha = 1
  }
  const rub = (x0: number, y0: number, x1: number, y1: number, r: number) => {
    const c = ink.current?.getContext('2d')
    if (!c) return
    c.globalCompositeOperation = 'destination-out'
    c.lineCap = 'round'
    c.lineWidth = r * 2
    c.beginPath()
    c.moveTo(x0, y0)
    c.lineTo(x1, y1)
    c.stroke()
    c.globalCompositeOperation = 'source-over'
  }
  const sun = (w: number) => {
    const x = w - 74
    const y = 66
    const ring = (r: number, from: number, to: number, cy = y) => {
      for (let a = from; a < to; a += 0.12) stroke(x + Math.cos(a) * r, cy + Math.sin(a) * r, x + Math.cos(a + 0.13) * r, cy + Math.sin(a + 0.13) * r, chalks[1 % chalks.length])
    }
    ring(24, 0, TAU)
    ring(12, 0.4, Math.PI - 0.4)
    for (const e of [-8, 8]) stroke(x + e, y - 8, x + e, y - 4, chalks[1 % chalks.length])
    for (let a = 0; a < TAU; a += TAU / 9) stroke(x + Math.cos(a) * 32, y + Math.sin(a) * 32, x + Math.cos(a) * 43, y + Math.sin(a) * 43, chalks[1 % chalks.length])
  }

  const draw = ({ ctx, w, h, dt, reduced, readColor }: Frame) => {
    s.readColor = readColor
    const H = h - LEDGE
    if (w < 1 || H < 1) return false
    const c = (ink.current ??= document.createElement('canvas'))
    if (s.w !== w || c.height !== Math.round(H * 2)) {
      // keep what is drawn when the page changes size
      const old = s.w ? c.cloneNode() as HTMLCanvasElement : null
      old?.getContext('2d')!.drawImage(c, 0, 0)
      c.width = w * 2
      c.height = H * 2
      const k = c.getContext('2d')!
      if (old) k.drawImage(old, 0, 0)
      k.scale(2, 2)
      if (!old && starter) sun(w)
      s.w = w
    }
    const p = s.path
    for (let i = 0; i + 3 < p.length; i += 2) {
      if (tool < 0) rub(p[i], p[i + 1], p[i + 2], p[i + 3], 24)
      else stroke(p[i], p[i + 1], p[i + 2], p[i + 3], chalks[tool % chalks.length])
      if (!reduced && s.dust.length < 60 && Math.random() < 0.5)
        s.dust.push([p[i + 2], p[i + 3], rand(-14, 14), rand(5, 30), rand(0.4, 0.9)])
    }
    p.splice(0, Math.max(0, p.length - 2))
    s.tone = tool < 0 ? '#e8ece4' : chalks[tool % chalks.length]

    let ex = s.px
    let ey = s.py
    let gone = 0
    if (!offline) {
      // zigzag from top to bottom
      const rows = Math.ceil(H / 62)
      const at = (u: number) => {
        const k = Math.min(rows - 0.001, u * rows)
        const f = k % 1
        const e = f * f * (3 - 2 * f)
        return [lerp(-20, w + 20, (k | 0) % 2 ? 1 - e : e), ((k | 0) + 0.5 + f * 0.4) * (H / rows)]
      }
      const last = at(s.wipe)
      s.wipe = reduced ? 1 : Math.min(1, s.wipe + dt / (0.35 + rows * 0.2))
      ;[ex, ey] = at(s.wipe)
      if (Math.abs(ex - last[0]) < w * 0.6) rub(last[0], last[1], ex, ey, 40)
      gone = s.wipe
      for (let i = 0; i < 3 && s.dust.length < 90 && !reduced; i++) s.dust.push([ex, ey + rand(-30, 30), rand(-40, 40), rand(10, 80), rand(0.4, 1)])
      if (s.wipe >= 1) {
        c.getContext('2d')!.clearRect(0, 0, w, H)
        s.w = 0
        setBoard(false)
        onWiped?.()
      }
    }

    ctx.clearRect(0, 0, w, h)
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, w, H)
    ctx.clip()
    ctx.drawImage(c, 0, 0, w, H)
    for (let i = s.dust.length; i--; ) {
      const d = s.dust[i]
      d[4] -= dt
      d[3] += 160 * dt
      d[0] += d[2] * dt
      d[1] += d[3] * dt
      if (d[4] <= 0) s.dust.splice(i, 1)
      ctx.globalAlpha = Math.max(0, d[4]) * 0.8
      ctx.fillStyle = s.tone
      ctx.fillRect(d[0], d[1], 1.8, 1.8)
    }
    ctx.restore()
    ctx.globalAlpha = 1

    // the tool in your hand
    if (s.down || (gone && gone < 1)) {
      ctx.save()
      ctx.translate(ex, ey)
      if (tool < 0 || gone) {
        ctx.rotate(gone ? Math.sin(gone * 50) * 0.12 : -0.2)
        felt(ctx, 0, 0, gone ? 1.5 : 1)
      } else {
        ctx.rotate(0.7)
        stick(ctx, -5, -44, 10, 44, s.tone)
      }
      ctx.restore()
    }
    return s.down || s.dust.length > 0 || (gone > 0 && gone < 1)
  }
  const { ref, wake } = useAnticCanvas(draw, show)

  useEffect(() => {
    s.wipe = 0
    if (offline) setBoard(true)
    else wake()
  }, [offline])

  useEffect(() => {
    const host = ref.current?.parentElement
    if (!host || !show) return
    const spot = (e: PointerEvent) => {
      const r = host.getBoundingClientRect()
      return [e.clientX - r.left, e.clientY - r.top]
    }
    const down = (e: PointerEvent) => {
      // the page underneath keeps its buttons, links and fields
      if (!e.isPrimary || e.button || (e.target as Element).closest('a,button,input,select,textarea,label,[tabindex]')) return
      const [x, y] = spot(e)
      if (y > host.clientHeight - LEDGE) return
      host.setPointerCapture(e.pointerId)
      s.down = true
      s.px = x
      s.py = y
      s.path.push(x, y, x + 0.5, y)
      wake()
    }
    const move = (e: PointerEvent) => {
      if (!s.down || !e.isPrimary) return
      for (const p of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) {
        const [x, y] = spot(p)
        s.path.push((s.px = x), (s.py = clamp(y, 0, host.clientHeight - LEDGE)))
      }
      wake()
    }
    const up = (e: PointerEvent) => {
      if (!e.isPrimary) return
      s.down = false
      s.path.length = 0
      wake()
    }
    host.addEventListener('pointerdown', down)
    host.addEventListener('pointermove', move)
    host.addEventListener('lostpointercapture', up)
    return () => {
      host.removeEventListener('pointerdown', down)
      host.removeEventListener('pointermove', move)
      host.removeEventListener('lostpointercapture', up)
      s.down = false
    }
  }, [show])

  const cell: CSSProperties = { position: 'relative', height: LEDGE, padding: 0, border: 0, background: 'none', cursor: 'pointer' }
  return (
    <AnticHost
      canvasRef={ref}
      className={className}
      style={{ ...style, ...(show && { paddingBottom: LEDGE, touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', cursor: 'crosshair' }) }}
    >
      {children}
      {show && (
        <>
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: `0 0 ${LEDGE}px`,
              pointerEvents: 'none',
              background: `radial-gradient(120% 90% at 30% 20%,#ffffff1f,#0000 60%),${boardColor}`,
              opacity: cover,
              boxShadow: 'inset 0 0 40px #0006',
              borderRadius: '6px 6px 0 0',
            }}
          />
          <div aria-hidden="true" style={{ position: 'absolute', inset: `-7px -7px ${LEDGE - 4}px`, border: '9px solid #a8703c', borderRadius: 10, boxShadow: 'inset 0 2px 5px #0008,0 0 0 1px #0004', pointerEvents: 'none' }} />
          <div
            role="group"
            aria-label="Chalks"
            style={{
              position: 'absolute',
              inset: 'auto -12px 0',
              height: LEDGE,
              display: 'flex',
              alignItems: 'end',
              gap: 10,
              padding: '0 26px',
              boxSizing: 'border-box',
              borderRadius: '3px 3px 7px 7px',
              background: 'linear-gradient(#0000 13px,#d39a5c 13px,#b87c44 18px,#8a5729)',
              cursor: 'default',
              zIndex: 2,
            }}
          >
            {chalks.map((c, i) => (
              <button key={i} type="button" aria-label={`Chalk ${i + 1}`} aria-pressed={tool === i} onClick={() => setTool(i)} style={{ ...cell, width: 40 }}>
                <span
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: tool === i ? -4 : 5,
                    transition: 'top .15s',
                    width: 38,
                    height: 11,
                    borderRadius: 4,
                    background: `linear-gradient(#fff8,#0000 45%,#0005),${c}`,
                    boxShadow: '0 2px 3px #0006',
                  }}
                />
              </button>
            ))}
            <span style={{ flex: 1 }} />
            <button type="button" aria-label="Eraser" aria-pressed={tool < 0} onClick={() => setTool(-1)} style={{ ...cell, width: 62 }}>
              <span
                style={{
                  position: 'absolute',
                  left: 0,
                  top: tool < 0 ? -12 : -5,
                  transition: 'top .15s',
                  width: 60,
                  height: 21,
                  borderRadius: 4,
                  background: 'linear-gradient(#e2b27b,#b97f46 45%,#4a4f5c 46%,#2d313b)',
                  boxShadow: '0 2px 4px #0007',
                }}
              />
            </button>
          </div>
        </>
      )}
    </AnticHost>
  )
}

function stick(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  const g = ctx.createLinearGradient(x, 0, x + w, 0)
  g.addColorStop(0, 'rgba(255,255,255,.5)')
  g.addColorStop(0.5, 'rgba(255,255,255,0)')
  g.addColorStop(1, 'rgba(0,0,0,.35)')
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, 3)
  for (const f of [color, g]) {
    ctx.fillStyle = f
    ctx.fill()
  }
}

function felt(ctx: CanvasRenderingContext2D, x: number, y: number, k: number) {
  ctx.scale(k, k)
  ctx.shadowColor = 'rgba(0,0,0,.5)'
  ctx.shadowBlur = 12
  ctx.shadowOffsetY = 5
  ctx.fillStyle = '#3b404c'
  ctx.beginPath()
  ctx.roundRect(x - 34, y - 19, 68, 38, 6)
  ctx.fill()
  ctx.shadowColor = 'transparent'
  const g = ctx.createLinearGradient(0, y - 16, 0, y + 14)
  g.addColorStop(0, '#edbf88')
  g.addColorStop(1, '#a86f39')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.roundRect(x - 34, y - 19, 68, 31, 6)
  ctx.fill()
  ctx.fillStyle = 'rgba(80,45,15,.35)'
  for (let i = 0; i < 4; i++) ctx.fillRect(x - 28, y - 13 + i * 6, 56, 1)
}
