import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { AnticHost, TAU, clamp, rand, useAnticCanvas, useEnabled, useReducedMotion, type AnticProps, type Frame } from '../../core'
import { isPrimaryPress } from '../../core/press'

export interface Chocolate {
  /** Shown on the card in the box once it has been bitten. */
  name: string
  /** Colour of the shell. */
  shell: string
  /** Colour of the middle. */
  filling: string
}

export interface ChocolateBoxGridProps extends AnticProps {
  /** What is in the box, in order. Default eight assorted. */
  chocolates?: Chocolate[]
  /** Chocolates in a row. Default 4. */
  columns?: number
  /** Width of the box in px. Default 380. */
  width?: number
  /** Colour of the box and its lid. Default deep red. */
  boxColor?: string
  /** Colour of the ribbon on the lid. Default gold. */
  ribbonColor?: string
  /** Words on the lid. Default "Assorted". */
  title?: string
  /** What the card says before anything is bitten. */
  hint?: string
  /** Bites it takes to finish one. Default 3. */
  bites?: number
  /** Called on the first bite of each chocolate. */
  onBite?: (chocolate: Chocolate, index: number) => void
  /** Called when the box is empty. */
  onFinish?: () => void
  className?: string
  style?: CSSProperties
}

const { sin, cos, min, max, PI, hypot } = Math
const BOX: Chocolate[] = [
  { name: 'Raspberry truffle', shell: '#4a2417', filling: '#d81e5b' },
  { name: 'Salted caramel', shell: '#8a4b25', filling: '#f0a63a' },
  { name: 'Pistachio cream', shell: '#f3e2c0', filling: '#8fbf4d' },
  { name: 'Orange fondant', shell: '#4a2417', filling: '#ff8a1f' },
  { name: 'Coconut', shell: '#8a4b25', filling: '#fffaf0' },
  { name: 'Violet cream', shell: '#4a2417', filling: '#a77be0' },
  { name: 'Hazelnut praline', shell: '#8a4b25', filling: '#b98452' },
  { name: 'Strawberry milk', shell: '#f3e2c0', filling: '#ff8fae' },
]

/**
 * A box of chocolates. Throw off the lid, then bite into one to find out what
 * is inside: a few more bites and it is gone, leaving its paper cup. Finish
 * the box and the lid comes back on a full one.
 */
export function ChocolateBoxGrid({
  chocolates = BOX,
  columns = 4,
  width = 380,
  boxColor = '#a3182f',
  ribbonColor = '#f0c04e',
  title = 'Assorted',
  hint = 'Take a bite',
  bites = 3,
  onBite,
  onFinish,
  className,
  style,
  ...schedule
}: ChocolateBoxGridProps) {
  const enabled = useEnabled(schedule)
  const still = useReducedMotion()
  const [lid, setLid] = useState<'on' | 'off' | 'held'>('on')
  const [says, setSays] = useState('')
  const lidEl = useRef<HTMLButtonElement | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const s = useRef({
    /** Bites taken out of each. */
    eaten: [] as number[],
    /** How far each one is still jumping from the last bite, 1 to 0. */
    jump: [] as number[],
    crumbs: [] as { x: number; y: number; vx: number; vy: number; r: number; color: string }[],
    grab: null as null | { id: number; x: number; y: number; moved: boolean },
    dx: 0,
    dy: 0,
  }).current

  const n = min(chocolates.length, 16)
  const rows = Math.ceil(n / columns)
  const pad = width * 0.045
  const cell = (width - pad * 2) / columns
  const card = 40
  const tall = rows * cell + pad * 2 + card

  const bite = (i: number) => {
    const c = chocolates[i]
    if (lid !== 'off' || (s.eaten[i] ?? 0) >= bites) return
    s.eaten[i] = (s.eaten[i] ?? 0) + 1
    s.jump[i] = 1
    const x = pad + ((i % columns) + 0.5) * cell
    const y = pad + (((i / columns) | 0) + 0.5) * cell
    for (let k = 0; k < 12; k++) s.crumbs.push({ x: x + cell * 0.15, y: y - cell * 0.1, vx: rand(-110, 150), vy: rand(-200, -20), r: rand(1.2, 3.4), color: k % 3 ? c.shell : c.filling })
    s.crumbs = s.crumbs.slice(-70)
    if (s.eaten[i] === 1) {
      setSays(c.name)
      onBite?.(c, i)
    }
    if (chocolates.slice(0, n).every((_, k) => (s.eaten[k] ?? 0) >= bites)) {
      onFinish?.()
      timer.current = setTimeout(() => {
        // the lid comes back on a full box
        setLid('on')
        setSays('')
        timer.current = setTimeout(() => {
          s.eaten = []
          wake()
        }, still ? 0 : 500)
      }, 1500)
    }
    wake()
  }

  const draw = ({ ctx, w, h, dt, reduced }: Frame) => {
    ctx.clearRect(0, 0, w, h)
    let busy = false
    for (let i = 0; i < n; i++) {
      const j = (s.jump[i] = reduced ? 0 : max(0, (s.jump[i] ?? 0) - dt * 3.6))
      if (j) busy = true
      ctx.save()
      ctx.translate(pad + ((i % columns) + 0.5) * cell, pad + (((i / columns) | 0) + 0.5) * cell)
      ctx.scale(cell / 100, cell / 100)
      cup(ctx)
      const e = s.eaten[i] ?? 0
      if (e < bites) {
        ctx.rotate(sin(j * 14) * j * 0.16)
        const k = 1 + sin(j * PI) * 0.12
        ctx.scale(k, k)
        sweet(ctx, i, chocolates[i], e / bites)
      }
      ctx.restore()
    }
    for (let i = s.crumbs.length - 1; i >= 0; i--) {
      const c = s.crumbs[i]
      c.vy += 900 * dt
      c.x += c.vx * dt
      c.y += c.vy * dt
      const fade = clamp((h - 30 - c.y) / 40, 0, 1)
      if (!fade || reduced) {
        s.crumbs.splice(i, 1)
        continue
      }
      busy = true
      ctx.globalAlpha = fade
      ctx.fillStyle = c.color
      ctx.fillRect(c.x - c.r, c.y - c.r, c.r * 2, c.r * 2)
    }
    ctx.globalAlpha = 1
    return busy
  }
  const { ref, wake } = useAnticCanvas(draw, enabled)

  useEffect(() => () => clearTimeout(timer.current), [])

  /* the lid */
  const place = (dx: number, dy: number) => {
    s.dx = dx
    s.dy = dy
    if (lidEl.current) lidEl.current.style.transform = `translate(${dx}px,${dy}px) rotate(${dx * 0.05}deg) scale(1.03)`
  }
  const lift = (e: PointerEvent) => {
    if (!isPrimaryPress(e)) return
    s.grab = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false }
    e.currentTarget.setPointerCapture(e.pointerId)
    setLid('held')
    place(0, -5)
  }
  const drag = (e: PointerEvent) => {
    const g = s.grab
    if (g?.id !== e.pointerId) return
    place(e.clientX - g.x, e.clientY - g.y - 5)
    g.moved = g.moved || hypot(s.dx, s.dy) > 12
  }
  const drop = () => {
    const g = s.grab
    if (!g) return
    s.grab = null
    // a small nudge falls shut again; a tap or a real pull takes it off
    if (g.moved && hypot(s.dx, s.dy) < 46) setLid('on')
    else open()
  }
  const open = () => setLid('off')

  const off = lid === 'off'
  const flap = max(1, hypot(s.dx, s.dy))
  const away = off ? `translate(${s.dx + (s.dx / flap) * 130}px,${s.dy + (s.dy / flap) * 130 - 20}px) rotate(${s.dx * 0.05 + (s.dx < 0 ? -16 : 16)}deg) scale(1.06)` : 'none'
  const shade = 'linear-gradient(135deg, rgba(255,255,255,.22), rgba(255,255,255,0) 45%, rgba(0,0,0,.28))'
  const satin = 'linear-gradient(90deg, rgba(0,0,0,.25), rgba(255,255,255,.45) 35%, rgba(255,255,255,0) 60%, rgba(0,0,0,.25))'

  return (
    <div data-antic="" className={className} style={{ position: 'relative', width, height: tall, ...style }}>
      <AnticHost
        canvasRef={ref}
        style={{ height: '100%', boxSizing: 'border-box', borderRadius: 12, background: `linear-gradient(rgba(20,0,0,.62), rgba(20,0,0,.42)), ${boxColor}`, boxShadow: `inset 0 0 0 5px ${boxColor}, inset 0 6px 18px rgba(0,0,0,.6), 0 10px 26px rgba(0,0,0,.35)` }}
      >
        {/* the paper card with the names */}
        <div aria-live="polite" style={{ position: 'absolute', left: pad + 4, right: pad + 4, bottom: 13, height: card - 8, display: 'grid', placeItems: 'center', borderRadius: 4, background: '#fbf1dc', color: '#5a2a1a', boxShadow: '0 1px 4px rgba(0,0,0,.5)', font: `italic 600 ${width * 0.043}px Georgia,serif` }}>
          {says || hint}
        </div>
        {chocolates.slice(0, n).map((_, i) => (
          <button
            key={i}
            type="button"
            tabIndex={off ? 0 : -1}
            aria-label={`Bite chocolate ${i + 1}`}
            onClick={() => bite(i)}
            style={{ position: 'absolute', left: pad + (i % columns) * cell, top: pad + ((i / columns) | 0) * cell, width: cell, height: cell, padding: 0, border: 0, borderRadius: '50%', background: 'none', cursor: 'pointer' }}
          />
        ))}
      </AnticHost>
      {enabled && (
        <button
          ref={lidEl}
          type="button"
          aria-label="Take the lid off"
          disabled={off}
          onPointerDown={lift}
          onPointerMove={drag}
          onPointerUp={drop}
          onPointerCancel={drop}
          onClick={(e) => {
            if (e.detail) return
            s.dx = 60
            s.dy = -90
            open()
          }}
          style={{
            position: 'absolute',
            inset: -5,
            zIndex: 4,
            padding: 0,
            border: 0,
            borderRadius: 14,
            cursor: 'grab',
            touchAction: 'none',
            background: `${shade}, ${boxColor}`,
            boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.18), 0 8px 22px rgba(0,0,0,.45)',
            transform: lid === 'held' ? `translate(${s.dx}px,${s.dy}px) rotate(${s.dx * 0.05}deg) scale(1.03)` : away,
            opacity: off ? 0 : 1,
            pointerEvents: off ? 'none' : 'auto',
            transition: lid === 'held' || still ? 'none' : off ? 'transform .55s cubic-bezier(.2,.7,.4,1), opacity .45s .1s' : 'transform .45s cubic-bezier(.3,1.3,.5,1), opacity .2s',
          }}
        >
          <span style={{ position: 'absolute', inset: 0, borderRadius: 14, overflow: 'hidden' }}>
            <i style={{ position: 'absolute', top: 0, bottom: 0, left: '17%', width: '8%', background: `${satin}, ${ribbonColor}` }} />
            <i style={{ position: 'absolute', left: 0, right: 0, top: '27%', height: width * 0.08, background: `${satin.replace('90deg', '180deg')}, ${ribbonColor}` }} />
          </span>
          <svg viewBox="-60 -45 120 100" style={{ position: 'absolute', left: '21%', top: '27%', width: '40%', transform: `translate(-50%,calc(-45% + ${width * 0.04}px))`, filter: 'drop-shadow(0 3px 3px rgba(0,0,0,.4))' }}>
            {[-1, 1].map((k) => (
              <g key={k} transform={`scale(${k} 1)`} fill={ribbonColor}>
                <path d="M0 0 8 6 34 48 24 46 17 54Z" />
                <path d="M0 0 8 6 34 48 24 46 17 54Z" fill="rgba(0,0,0,.2)" />
                <path d="M0 0C14-42 58-38 54-6 50 18 20 14 0 0Z" />
                <path d="M0 0C14-42 58-38 54-6 50 18 20 14 0 0Z" fill="rgba(255,255,255,.16)" />
                <path d="M12-5C24-28 48-26 45-7 42 6 24 4 12-5Z" fill="rgba(70,30,0,.4)" />
              </g>
            ))}
            <rect x="-9" y="-10" width="18" height="19" rx="6" fill={ribbonColor} />
            <rect x="-9" y="-10" width="18" height="19" rx="6" fill="rgba(255,255,255,.3)" />
          </svg>
          <span style={{ position: 'absolute', right: '7%', bottom: '14%', width: '62%', textAlign: 'right', color: ribbonColor, font: `italic 700 ${width * 0.105}px Georgia,serif`, textShadow: '0 1px 1px rgba(0,0,0,.5)' }}>{title}</span>
        </button>
      )}
    </div>
  )
}

/** A pleated paper cup, 100 units across. */
function cup(ctx: CanvasRenderingContext2D) {
  ctx.beginPath()
  for (let i = 0; i < 56; i++) {
    const a = (i * TAU) / 56
    const d = i % 2 ? 46 : 42.5
    ctx.lineTo(cos(a) * d, sin(a) * d)
  }
  ctx.closePath()
  ctx.fillStyle = '#6b3a22'
  ctx.fill()
  const g = ctx.createRadialGradient(0, 0, 20, 0, 0, 46)
  g.addColorStop(0, 'rgba(0,0,0,.6)')
  g.addColorStop(0.75, 'rgba(0,0,0,.25)')
  g.addColorStop(1, 'rgba(255,220,170,.35)')
  ctx.fillStyle = g
  ctx.fill()
  ctx.strokeStyle = 'rgba(255,225,180,.25)'
  ctx.lineWidth = 0.8
  ctx.beginPath()
  for (let i = 0; i < 28; i++) {
    const a = ((i * 2 + 1) * TAU) / 56
    ctx.moveTo(cos(a) * 33, sin(a) * 33)
    ctx.lineTo(cos(a) * 45, sin(a) * 45)
  }
  ctx.stroke()
}

/** One chocolate in one of four shapes, with `gone` of it bitten off. */
function sweet(ctx: CanvasRenderingContext2D, i: number, c: Chocolate, gone: number) {
  const kind = i % 4
  const pale = parseInt(c.shell.slice(1, 3), 16) > 180
  const shape = (k: number) => {
    ctx.beginPath()
    if (kind === 0) ctx.roundRect(-29 * k, -29 * k, 58 * k, 58 * k, 8)
    else if (kind === 1) ctx.arc(0, 0, 32 * k, 0, TAU)
    else if (kind === 2) {
      ctx.moveTo(0, 32 * k)
      ctx.bezierCurveTo(-50 * k, 0, -34 * k, -44 * k, 0, -19 * k)
      ctx.bezierCurveTo(34 * k, -44 * k, 50 * k, 0, 0, 32 * k)
    } else ctx.ellipse(0, 0, 35 * k, 26 * k, -0.5, 0, TAU)
  }
  /** Keep only what the teeth have left; `d` widens the bite. */
  const teeth = (d: number) => {
    if (!gone) return
    // the line of the teeth comes in from the top right
    ctx.rotate(-PI / 4)
    const x = 32 - gone * 54 - d
    ctx.beginPath()
    ctx.rect(-70, -70, 70 + x, 140)
    ctx.clip()
    for (let k = -2; k <= 2; k++) {
      ctx.beginPath()
      ctx.rect(-70, -70, 140, 140)
      ctx.arc(x + 2 - k * k * 0.8, k * 17, 10, 0, TAU)
      ctx.clip('evenodd')
    }
    ctx.rotate(PI / 4)
  }
  ctx.save()
  ctx.translate(2, 4)
  teeth(0)
  shape(1)
  ctx.fillStyle = 'rgba(0,0,0,.4)'
  ctx.fill()
  ctx.restore()
  // the shell, bitten through
  ctx.save()
  teeth(0)
  shape(1)
  ctx.fillStyle = c.shell
  ctx.fill()
  if (gone) {
    shape(0.86)
    ctx.fillStyle = c.filling
    ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,.25)'
    ctx.fill()
  }
  ctx.restore()
  // the top, bitten back a little further so that the middle shows
  ctx.save()
  teeth(gone ? 9 : 0)
  shape(1)
  ctx.fillStyle = c.shell
  ctx.fill()
  ctx.clip()
  let g = ctx.createLinearGradient(-28, -30, 26, 32)
  g.addColorStop(0, 'rgba(255,240,220,.5)')
  g.addColorStop(0.4, 'rgba(255,240,220,.04)')
  g.addColorStop(1, 'rgba(0,0,0,.42)')
  ctx.fillStyle = g
  ctx.fillRect(-50, -50, 100, 100)
  shape(0.78)
  ctx.fillStyle = c.shell
  ctx.fill()
  g = ctx.createLinearGradient(-20, -24, 18, 26)
  g.addColorStop(0, 'rgba(255,245,230,.34)')
  g.addColorStop(1, 'rgba(0,0,0,.12)')
  ctx.fillStyle = g
  ctx.fill()
  // piping on top
  ctx.strokeStyle = pale ? '#7a4224' : '#f3dfb8'
  ctx.lineWidth = 3
  ctx.lineCap = 'round'
  ctx.beginPath()
  if (kind === 0) {
    for (let k = -2; k <= 2; k++) {
      ctx.moveTo(-26 + k * 11, 26)
      ctx.lineTo(6 + k * 11, -26)
    }
  } else if (kind === 1) {
    for (let k = 0; k < 34; k++) ctx.lineTo(cos(k * 0.42) * k * 0.62, sin(k * 0.42) * k * 0.62)
  } else if (kind === 3) {
    for (let k = -8; k <= 8; k++) ctx.lineTo(k * 3.1, (k % 2 ? 9 : -9) - k * 1.7)
  } else {
    ctx.moveTo(-14, -8)
    ctx.quadraticCurveTo(-8, 6, 0, 15)
    ctx.quadraticCurveTo(8, 6, 14, -8)
  }
  ctx.stroke()
  // gloss
  ctx.fillStyle = 'rgba(255,255,255,.6)'
  ctx.beginPath()
  ctx.ellipse(-15, -17, 8, 3, -0.7, 0, TAU)
  ctx.fill()
  ctx.restore()
}
