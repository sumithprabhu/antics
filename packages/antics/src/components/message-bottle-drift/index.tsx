import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { AnticHost, TAU, clamp, lerp, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame, inert } from '../../core'
import { isCovered } from '../../core/press'

export interface MessageBottleDriftProps extends AnticProps {
  /** The footer or card the water laps against. */
  children: ReactNode
  /** What the message in the bottle says. */
  note?: string
  /** Hint in the reply box. */
  placeholder?: string
  /** Called with the text the reader casts out, if they wrote any. */
  onCast?: (text: string) => void
  /** Glass colour. Default `"#5fc99a"`. */
  glassColor?: string
  /** Water colour. Default `"#2f8fc4"`. */
  waterColor?: string
  /** Paper colour. Default `"#f7e8c6"`. */
  paperColor?: string
  /** Length of the bottle in px. Default 92. */
  size?: number
  /** How choppy the water is, 1 is normal. Default 1. */
  waves?: number
  className?: string
  style?: CSSProperties
}

interface Bit { x: number; y: number; vx: number; vy: number; r: number; cork?: boolean }

const { abs, atan2, exp, hypot, max, min, sin } = Math
const TOP = 250
const DEEP = 30 // waterline above the element
const GAP = 8 // between columns of the surface
const mix = (c: string, to: string, pct: number) => `color-mix(in srgb, ${c}, ${to} ${pct}%)`

/**
 * A corked bottle bobs on water along the top edge of a footer. Tap it: the
 * cork pops out and the message unrolls. Write something back and the bottle
 * is hurled out to sea, and another one washes in. It can be thrown about too.
 */
export function MessageBottleDrift({
  children,
  note = 'Greetings from the far side of the page. The weather is fine and nobody has scrolled this far in weeks.',
  placeholder = 'Write back…',
  onCast,
  glassColor = '#5fc99a',
  waterColor = '#2f8fc4',
  paperColor = '#f7e8c6',
  size = 92,
  waves = 1,
  className,
  style,
  ...schedule
}: MessageBottleDriftProps) {
  const enabled = useEnabled(schedule)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const key = useRef<HTMLButtonElement | null>(null)
  const paper = useRef<HTMLDivElement | null>(null)
  const s = useRef({
    x: -1,
    y: 0,
    vx: 0,
    vy: 0,
    a: -0.4,
    va: 0,
    far: 0, // 0 here, 1 on the horizon
    cast: false,
    held: false,
    was: false,
    lx: 0,
    ly: 0,
    moved: 0,
    open: 0,
    wet: true,
    calm: 1,
    idle: 0,
    h: new Float32Array(0),
    v: new Float32Array(0),
    bits: [] as Bit[],
    cursor: '',
  }).current
  const L = size
  const hit = (x: number, y: number) => !s.cast && hypot(x - s.x, y - s.y) < L * 0.52

  const pop = () => {
    s.bits.push({ x: s.x + Math.cos(s.a) * L * 0.5, y: s.y + sin(s.a) * L * 0.5, vx: rand(40, 130), vy: -430, r: L * 0.075, cork: true })
    s.vy += 90
    setOpen(true)
    wake()
  }
  const close = (cast?: boolean) => {
    setOpen(false)
    key.current?.focus({ preventScroll: true })
    if (cast) {
      if (text.trim()) onCast?.(text.trim())
      setText('')
      s.cast = true
      s.far = 0
      s.idle = 0
      s.vx = 330
      s.vy = -620
      s.va = 9
      s.wet = false
    }
    wake()
  }

  useEffect(() => {
    if (open) paper.current?.focus({ preventScroll: true })
  }, [open])

  const draw = ({ ctx, w, h, dt, t, pointer, reduced }: Frame) => {
    const line = TOP - DEEP
    const n = Math.ceil(w / GAP) + 1
    if (s.h.length !== n) {
      s.h = new Float32Array(n)
      s.v = new Float32Array(n)
      s.x = s.x < 0 ? w * 0.3 : clamp(s.x, L / 2, w - L / 2)
      if (!s.y) s.y = line
    }
    const { h: H, v: V } = s
    const { x: px, y: py } = pointer
    s.idle = pointer.inside && hypot(pointer.vx, pointer.vy) > 10 ? 0 : s.idle + dt
    s.calm = reduced ? 0.6 : lerp(s.calm, s.idle > 12 && !open ? 0 : 1, min(1, dt * 0.8))
    const roll = (x: number, k: number) => waves * s.calm * (sin(x * 0.021 + t * 1.3 * k) * 4 + sin(x * 0.047 - t * 1.9 * k) * 2)
    const surf = (x: number) => line + roll(x, 1) + H[clamp(Math.round(x / GAP), 0, n - 1)]
    const poke = (x: number, power: number) => {
      for (let i = 0; i < n; i++) V[i] += power * exp(-((i - x / GAP) ** 2) / 7)
    }
    const splash = (x: number, k: number, up: number) => {
      while (k-- > 0 && s.bits.length < 70) s.bits.push({ x: x + rand(-14, 14), y: line, vx: rand(-110, 110), vy: -rand(up * 0.3, up), r: rand(1.4, 3.4) })
    }

    let stir = 0
    for (let k = 0; k < 2; k++) {
      const q = dt / 2
      for (let i = 0; i < n; i++) V[i] = (V[i] + ((H[max(0, i - 1)] + H[min(n - 1, i + 1)] - 2 * H[i]) * 700 - H[i] * 60) * q) * exp(-1.8 * q)
      for (let i = 0; i < n; i++) stir = max(stir, abs((H[i] = clamp(H[i] + V[i] * q, -30, 26))))
    }

    /* pick it up, throw it, or tap it */
    const pressed = pointer.down && !s.was
    s.was = pointer.down
    const over = hit(px, py)
    if (pressed && over && !open) {
      s.held = true
      s.lx = px
      s.ly = py
      s.moved = 0
    }
    if (s.held) {
      s.moved = max(s.moved, hypot(px - s.lx, py - s.ly))
      if (!pointer.down) {
        s.held = false
        if (s.moved < 7) pop()
        else {
          s.vx = clamp(pointer.vx, -900, 900)
          s.vy = clamp(pointer.vy, -900, 700)
          s.va = s.vx * 0.012
        }
      }
    }

    /* the bottle: carried, flying, or floating */
    const float = surf(s.x) + L * 0.02
    if (s.cast) {
      // shrinks towards the horizon as it flies; past 1 it fades away
      s.far = s.wet ? s.far + dt * 0.7 : min(1, s.far + dt / 1.15)
      const down = line - 9
      if (!s.wet) {
        s.vy += 1150 * dt
        s.x += s.vx * dt
        s.y += s.vy * dt
        s.a += s.va * dt
        if (s.y > down && s.vy > 0) {
          splash(s.x, 14, 190)
          s.wet = true
        }
      } else {
        s.y = down + sin(t * 3)
        s.a = -0.5 + sin(t * 2) * 0.2
        s.x += 26 * dt
      }
      s.x = min(s.x, w - 20)
      if (s.far > 1.9 || reduced) {
        s.cast = false
        s.far = 0
        s.wet = true
        s.x = reduced ? w * 0.3 : -L
        s.y = line
        s.vx = 150
        s.vy = 0
      }
    } else if (s.held && s.moved >= 7) {
      const ox = s.x
      s.x = clamp(px, L / 2, w - L / 2)
      s.y = clamp(py, L / 2, line + 12)
      s.va = lerp(s.va, clamp((s.x - ox) / (dt || 1), -700, 700) * 0.006, 0.3)
      s.a = lerp(s.a, -0.4 + s.va * 0.3, min(1, dt * 12))
      s.wet = s.y > float - 6
    } else if (!reduced) {
      const under = s.y > float - 4
      if (under) {
        if (!s.wet && s.vy > 120) {
          poke(s.x, s.vy * 0.5)
          splash(s.x, 16, min(420, s.vy * 0.7))
        }
        s.vy += (float - s.y) * 90 * dt
        s.vy *= exp(-3.4 * dt)
        const slope = (surf(s.x + 24) - surf(s.x - 24)) / 48
        const aim = (open ? -0.95 : -0.42) + slope * 0.8 + (s.held ? 0.12 : 0)
        const turn = atan2(sin(aim - s.a), Math.cos(aim - s.a))
        s.va = (s.va + turn * 40 * dt) * exp(-4 * dt)
        s.vx = lerp(s.vx, s.x < w * 0.2 ? 60 : open ? 0 : sin(t * 0.23) * 14 * s.calm, min(1, dt * 1.6))
      } else s.vy += 1150 * dt
      s.wet = under
      s.x += s.vx * dt
      s.y += s.vy * dt
      s.a += s.va * dt
      if (s.x > w - L / 2 || (s.x < L / 2 && s.vx < 0)) s.vx *= -0.5
      s.x = min(s.x, w - L / 2)
      if (s.y < L / 2) {
        s.y = L / 2
        s.vy = abs(s.vy) * 0.2
      }
    } else s.y = float

    /* ---------------- drawing ---------------- */
    ctx.clearRect(0, 0, w, h)
    ctx.lineCap = 'round'
    // one band of water: a wavy top, solid enough to hide what is under it
    const band = (lift: number, k: number, fill: string, crest: string) => {
      ctx.beginPath()
      ctx.moveTo(-9, TOP + 9)
      for (let i = -1; i <= n; i++) ctx.lineTo(i * GAP, line - lift + (k > 0 ? roll(i * GAP, 1) + (H[i] ?? 0) : roll(i * GAP + 90, k) * 0.7))
      ctx.lineTo(w + 9, TOP + 9)
      ctx.fillStyle = fill
      ctx.fill()
      ctx.strokeStyle = crest
      ctx.lineWidth = 1.6
      ctx.stroke()
    }
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, w, TOP)
    ctx.clip()
    band(9, -0.7, mix(waterColor, '#04142c', 35), mix(waterColor, '#ffffff90', 30))
    ctx.save()
    ctx.translate(s.x, s.y)
    ctx.rotate(s.a)
    const far = min(1, s.far)
    ctx.scale(L * (1 - far * 0.62), L * (1 - far * 0.62))
    ctx.globalAlpha = clamp((1.9 - s.far) * 2, 0, 1)
    bottle(ctx, glassColor, paperColor, open)
    ctx.restore()
    band(0, 1, mix(waterColor, 'transparent', 30), '#ffffffb0')
    ctx.restore()

    s.bits = s.bits.filter((b) => {
      b.vy += 900 * dt
      b.x += b.vx * dt
      b.y += b.vy * dt
      ctx.fillStyle = b.cork ? '#c98f55' : mix(waterColor, '#fff', 55)
      ctx.beginPath()
      if (b.cork) ctx.roundRect(b.x - b.r, b.y - b.r, b.r * 2, b.r * 2, 3)
      else ctx.arc(b.x, b.y, b.r, 0, TAU)
      ctx.fill()
      if (b.y < line || b.vy < 0) return true
      poke(b.x, b.cork ? 90 : 5)
      return false
    })

    if (key.current) key.current.style.transform = `translate(${s.x - L / 2}px,${s.y - TOP - L / 2}px)`
    const want = s.held ? 'grabbing' : over && !open ? 'grab' : ''
    if (want !== s.cursor) document.documentElement.style.cursor = s.cursor = want
    if (reduced || (s.calm < 0.02 && stir < 0.3 && !s.cast && !s.held && !s.bits.length)) return false
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)

  useEffect(() => {
    if (!enabled) return
    const guard = (e: MouseEvent | TouchEvent) => {
      if (isCovered(e, ref.current)) return
      const p = 'touches' in e ? e.touches[0] : e
      const r = ref.current!.getBoundingClientRect()
      if (!paper.current?.contains(e.target as Node) && hit(p.clientX - r.left, p.clientY - r.top)) e.preventDefault()
    }
    window.addEventListener('mousedown', guard)
    window.addEventListener('touchstart', guard, { passive: false })
    return () => {
      window.removeEventListener('mousedown', guard)
      window.removeEventListener('touchstart', guard)
      if (s.cursor) document.documentElement.style.cursor = s.cursor = ''
    }
  }, [enabled, size])

  const field: CSSProperties = { font: 'inherit', color: 'inherit', border: 0, borderRadius: 6, padding: '6px 9px', minWidth: 0 }
  return (
    <AnticHost canvasRef={ref} bleed={[TOP, 0, 0, 0]} className={className} style={style}>
      {children}
      {enabled && (
        <>
          <button
            ref={key}
            type="button"
            aria-label="Open the message in the bottle"
            aria-expanded={open}
            onClick={pop}
            disabled={open}
            style={{ position: 'absolute', top: 0, left: 0, width: L, height: L, padding: 0, border: 0, borderRadius: L, background: 'none', pointerEvents: 'none' }}
          />
          <div
            ref={inert(!open, paper)}
            role="group"
            tabIndex={-1}
            aria-label="Message in the bottle"
            onKeyDown={(e: KeyboardEvent) => e.key === 'Escape' && !e.nativeEvent.isComposing && close()}
            style={{
              position: 'absolute',
              zIndex: 2,
              bottom: `calc(100% + ${DEEP + 22}px)`,
              left: 0,
              right: 0,
              margin: '0 auto',
              width: 'min(310px, 92%)',
              boxSizing: 'border-box',
              padding: '16px 18px 14px',
              borderRadius: 3,
              color: '#4a3620',
              font: 'italic 15px/1.45 Georgia, serif',
              background: `linear-gradient(${mix(paperColor, '#7a5520', 34)}, ${paperColor} 12px, ${paperColor} calc(100% - 12px), ${mix(paperColor, '#7a5520', 34)})`,
              boxShadow: '0 10px 28px rgba(0,0,0,.4)',
              transformOrigin: `${clamp((s.x / (ref.current?.offsetWidth || 1)) * 100, 0, 100)}% 100%`,
              transform: open ? 'none' : 'translateY(40px) scale(.18,.02)',
              opacity: open ? 1 : 0,
              transition: 'transform .42s cubic-bezier(.3,1.35,.5,1), opacity .16s',
            }}
          >
            <button type="button" aria-label="Put the message back" onClick={() => close()} style={{ ...field, float: 'right', background: 'none', margin: '-8px -10px 0 4px', cursor: 'pointer' }}>
              ✕
            </button>
            {note}
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <input
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  // The reply may be inside the host's form; Enter casts only this message.
                  if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229) return
                  e.preventDefault()
                  e.stopPropagation()
                  close(true)
                }}
                placeholder={placeholder}
                aria-label={placeholder || 'Reply'}
                maxLength={140}
                style={{ ...field, flex: 1, background: 'rgba(120,80,30,.13)' }}
              />
              <button type="button" onClick={() => close(true)} style={{ ...field, background: '#7a4f26', color: '#fff', cursor: 'pointer' }}>Cast</button>
            </div>
          </div>
        </>
      )}
    </AnticHost>
  )
}

/** The bottle lying along x, neck to the right, one unit long. */
function bottle(ctx: CanvasRenderingContext2D, glass: string, paper: string, open: boolean) {
  const shape = new Path2D(
    'M-.44-.17Q-.5-.17-.5-.1V.1Q-.5.17-.44.17H.08Q.2.17.25.075H.42V-.075H.25Q.2-.17.08-.17Z',
  )
  ctx.fillStyle = mix(glass, 'transparent', 55)
  ctx.fill(shape)
  if (open) {
    ctx.fillStyle = mix(glass, '#001a10', 40)
  } else {
    /* rolled paper with a ribbon, seen through the glass */
    ctx.fillStyle = paper
    ctx.beginPath()
    ctx.roundRect(-0.38, -0.085, 0.5, 0.17, 0.05)
    ctx.fill()
    ctx.fillStyle = 'rgba(110,70,20,.35)'
    ctx.fillRect(-0.36, 0.02, 0.46, 0.02)
    ctx.fillStyle = '#d8434e'
    ctx.fillRect(-0.17, -0.09, 0.06, 0.18)
    ctx.fillStyle = '#c98f55'
    ctx.beginPath()
    ctx.roundRect(0.37, -0.06, 0.14, 0.12, 0.025)
    ctx.fill()
  }
  const g = ctx.createLinearGradient(0, -0.17, 0, 0.17)
  g.addColorStop(0, mix(glass, 'transparent', 45))
  g.addColorStop(0.5, mix(glass, 'transparent', 88))
  g.addColorStop(1, mix(glass, '#00281890', 45))
  ctx.fillStyle = g
  ctx.fill(shape)
  ctx.strokeStyle = mix(glass, '#fff', 25)
  ctx.lineWidth = 0.022
  ctx.stroke(shape)
  ctx.fillStyle = mix(glass, '#fff', 15)
  ctx.beginPath()
  ctx.roundRect(0.37, -0.095, 0.05, 0.19, 0.02)
  ctx.fill()
  ctx.strokeStyle = 'rgba(255,255,255,.8)'
  ctx.lineWidth = 0.03
  ctx.beginPath()
  ctx.moveTo(-0.4, -0.115)
  ctx.lineTo(-0.02, -0.115)
  ctx.moveTo(0.06, -0.11)
  ctx.lineTo(0.09, -0.105)
  ctx.stroke()
}
