import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { AnticHost, clamp, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'

const hide = (el: HTMLElement | null) => void (el && (el.inert = true)) // once, when the back first appears; turning it over changes it from then on

export interface LanyardIdBadgeProps extends AnticProps {
  /** Your own front. Replaces the built-in layout made from the props below. */
  children?: ReactNode
  /** Your own back. The default is a barcode. */
  back?: ReactNode
  /** Name on the badge. */
  name?: string
  /** Line under the name. */
  role?: string
  /** Company or event, shown at the top and printed along the band. */
  org?: string
  /** Photo URL. Without one the badge shows initials. */
  photo?: string
  /** Accent colour of the badge and the band. Default `"#6d5dfc"`. */
  color?: string
  /** Text printed along the band. Defaults to `org`. */
  bandText?: string
  /** Band length in px. Default 90. */
  length?: number
  /** Card width in px. Default 180. */
  width?: number
  /** Strength of the shine, 0 to 1. Default 0.7. */
  shine?: number
  /** Called when the badge turns over. */
  onFlip?: (side: 'front' | 'back') => void
  className?: string
  style?: CSSProperties
}

const M = 9 // band nodes 0..M, M is the clip; node M + 1 is the weight of the card
const HOLE = 13 // the clip sits this far below the top edge of the card
const PI = Math.PI
const face: CSSProperties = {
  backfaceVisibility: 'hidden',
  WebkitBackfaceVisibility: 'hidden',
  borderRadius: 16,
  overflow: 'hidden',
  boxSizing: 'border-box',
}

/**
 * An ID badge hanging from a lanyard. Drag it and the band swings, stretches
 * and goes slack; flick it to spin it round, or tap to turn it over. A foil
 * shine runs across the card as it moves.
 */
export function LanyardIdBadge({
  children,
  back,
  name = 'Your Name',
  role = 'Guest',
  org = 'antics',
  photo,
  color = '#6d5dfc',
  bandText = org,
  length = 90,
  width = 180,
  shine = 0.7,
  onFlip,
  className,
  style,
  ...schedule
}: LanyardIdBadgeProps) {
  const enabled = useEnabled(schedule)
  const card = useRef<HTMLDivElement | null>(null)
  const onFlipRef = useRef(onFlip)
  onFlipRef.current = onFlip
  const s = useRef({
    x: new Float64Array(M + 2),
    y: new Float64Array(M + 2),
    ox: new Float64Array(M + 2),
    oy: new Float64Array(M + 2),
    w: 0,
    len: 0,
    held: false,
    was: false,
    slow: false,
    moved: false,
    gx: 0, // where on the card it is held: across, and down from the clip
    gy: 0,
    side: 0, // half turns so far; odd shows the back
    yaw: 0,
    dyaw: 0,
    pitch: 0,
    dpitch: 0,
  }).current

  const draw = ({ ctx, w, h, dt, pointer, reduced }: Frame) => {
    const el = card.current
    if (!el) return false
    const { x, y, ox, oy } = s
    const L = Math.max(60, el.offsetHeight * 0.6) // clip to centre of mass
    const seg = length / M
    const cx = w / 2
    if (s.w !== w || s.len !== length || reduced) {
      // hang it straight; the first time, let it drop in from the side
      const a = s.w || reduced ? 0 : 0.5
      for (let i = 0; i < M + 2; i++) {
        const d = i > M ? length + L : i * seg
        x[i] = ox[i] = cx + Math.sin(a) * d
        y[i] = oy[i] = Math.cos(a) * d
      }
      s.w = w
      s.len = length
    }

    if (s.was && !s.held && Math.abs(pointer.vx) > 650) {
      s.side += Math.sign(pointer.vx) * Math.min(4, Math.round(Math.abs(pointer.vx) / 650))
      turned()
    }
    s.was = s.held

    let busy = 0
    const over =
      !s.held && pointer.inside && Math.abs(pointer.x - x[M]) < width / 2 && pointer.y > y[M] - HOLE && pointer.y < y[M] + el.offsetHeight - HOLE
    if (!reduced) {
      const n = Math.max(1, Math.ceil(dt / 0.009))
      const q = dt / n
      for (let k = 0; k < n && q; k++) {
        const drag = Math.exp(-q * (s.held ? 5 : s.slow ? 3.5 : 1.4)) // small swings die out sooner
        const cap = (s.held ? 1300 : 620) * q
        for (let i = 1; i < M + 2; i++) {
          const vx = clamp((x[i] - ox[i]) * drag, -cap, cap)
          const vy = clamp((y[i] - oy[i]) * drag, -cap, cap)
          ox[i] = x[i]
          oy[i] = y[i]
          x[i] += vx
          y[i] += vy + 2600 * q * q
        }
        // brushing past gives it a push
        if (over) x[M + 1] += clamp(pointer.vx, -1500, 1500) * q * q * 2
        for (let it = 0; it < 14; it++) {
          if (s.held) {
            // move clip and weight together so the spot under the pointer stays there
            const ax = (x[M + 1] - x[M]) / L
            const ay = (y[M + 1] - y[M]) / L
            const f = clamp(s.gy / L, 0, 1.4)
            const u = 1 / ((1 - f) * (1 - f) + f * f)
            const ex = (pointer.x - (x[M] + ax * s.gy + ay * s.gx)) * u * 0.5
            const ey = (pointer.y - (y[M] + ay * s.gy - ax * s.gx)) * u * 0.5
            x[M] += ex * (1 - f)
            y[M] += ey * (1 - f)
            x[M + 1] += ex * f
            y[M + 1] += ey * f
          }
          for (let i = M; i >= 0; i--) {
            const rest = i === M ? L : seg
            const dx = x[i + 1] - x[i]
            const dy = y[i + 1] - y[i]
            const d = Math.hypot(dx, dy) || 1
            // the band can fold but not push; the card is rigid
            if (i < M && d < rest) continue
            const a = i === 0 ? 0 : i === M ? 0.75 : 0.5 // share taken by the upper node
            const b = i === M ? 0.25 : i === 0 ? 1 : i === M - 1 ? 0.2 : 0.5
            const e = (d - rest) / d / (a + b)
            x[i] += dx * e * a
            y[i] += dy * e * a
            x[i + 1] -= dx * e * b
            y[i + 1] -= dy * e * b
          }
        }
      }
      for (let i = 1; i < M + 2; i++) busy = Math.max(busy, Math.abs(x[i] - ox[i]) + Math.abs(y[i] - oy[i]))
      s.slow = busy < 0.6
    }

    // turning: the card lags behind sideways movement and leans towards the cursor
    let yaw = s.side * PI
    let pitch = 0
    if (over) {
      yaw += clamp((pointer.x - x[M]) / width, -0.5, 0.5) * 0.8
      pitch = clamp((y[M] + el.offsetHeight / 2 - pointer.y) / el.offsetHeight, -0.5, 0.5) * 0.5
    } else yaw += clamp(s.held ? pointer.vx * 0.0007 : (x[M + 1] - ox[M + 1]) * 0.09, -0.7, 0.7)
    if (reduced) {
      s.yaw = s.side * PI
      s.pitch = 0
    } else {
      s.dyaw += ((yaw - s.yaw) * 70 - s.dyaw * 6.5) * dt
      s.dpitch += ((pitch - s.pitch) * 110 - s.dpitch * 12) * dt
      s.yaw += s.dyaw * dt
      s.pitch += s.dpitch * dt
    }
    const tilt = Math.atan2(x[M] - x[M + 1], y[M + 1] - y[M])
    el.style.transform = `translate(${(x[M] - cx).toFixed(2)}px,${(y[M] - length).toFixed(2)}px) rotate(${tilt.toFixed(4)}rad) perspective(800px) rotateX(${s.pitch.toFixed(4)}rad) rotateY(${s.yaw.toFixed(4)}rad)`
    // the light stays where it is, so the shine slides as the card turns
    const lean = Math.sin(s.yaw) * Math.cos(s.yaw)
    el.style.setProperty('--s', `${(50 + lean * 75 + tilt * 70 + s.pitch * 50).toFixed(1)}%`)

    paint(ctx, w, h)
    return s.held || busy > 0.03 || Math.abs(s.dyaw) + Math.abs(s.dpitch) > 0.02 || Math.abs(yaw - s.yaw) > 0.01
  }

  const paint = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const { x, y } = s
    ctx.clearRect(0, 0, w, h)
    ctx.lineJoin = 'round'
    // two halves of one loop, meeting at the clip
    for (const side of [-1, 1]) {
      const at = (i: number) => x[i] + side * 30 * (1 - i / M) ** 1.3
      const trace = () => {
        ctx.beginPath()
        ctx.moveTo(at(0), y[0] - 12)
        for (let i = 1; i < M; i++) ctx.quadraticCurveTo(at(i), y[i], (at(i) + at(i + 1)) / 2, (y[i] + y[i + 1]) / 2)
        ctx.lineTo(x[M], y[M] - 16)
      }
      trace()
      ctx.lineWidth = 15
      ctx.strokeStyle = color
      ctx.stroke()
      // the half behind is in shade, and both have a woven edge
      ctx.strokeStyle = side < 0 ? 'rgba(0,0,0,.38)' : 'rgba(255,255,255,.1)'
      ctx.stroke()
      ctx.lineWidth = 11
      ctx.setLineDash([1.5, 2.5])
      ctx.strokeStyle = 'rgba(0,0,0,.1)'
      ctx.stroke()
      ctx.setLineDash([])
      if (side > 0 && bandText) {
        ctx.fillStyle = 'rgba(255,255,255,.9)'
        ctx.font = '700 8px system-ui,sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        const step = Math.max(2, Math.ceil((ctx.measureText(bandText).width + 12) / (length / M)))
        for (let i = step / 2; i < M - 0.8; i += step) {
          const a = Math.floor(i)
          const t = i - a
          ctx.save()
          ctx.translate(at(a) + (at(a + 1) - at(a)) * t, y[a] + (y[a + 1] - y[a]) * t)
          ctx.rotate(Math.atan2(y[a + 1] - y[a], at(a + 1) - at(a)))
          ctx.fillText(bandText, 0, 0)
          ctx.restore()
        }
      }
    }
    // crimp, swivel and hook
    const turn = Math.max(0.25, Math.abs(Math.cos(s.yaw)))
    ctx.save()
    ctx.translate(x[M], y[M])
    ctx.rotate(Math.atan2(x[M - 1] - x[M], y[M] - y[M - 1]) * -0.5)
    const g = ctx.createLinearGradient(-9, 0, 9, 0)
    g.addColorStop(0, '#8d95a5')
    g.addColorStop(0.4, '#f7f9fc')
    g.addColorStop(1, '#737b8c')
    ctx.fillStyle = ctx.strokeStyle = g
    ctx.beginPath()
    ctx.roundRect(-10, -28, 20, 11, 2.5)
    ctx.rect(-3, -18, 6, 6)
    ctx.fill()
    ctx.lineWidth = 2.6
    ctx.beginPath()
    ctx.ellipse(0, -5, 5.5 * turn, 8, 0, 0, PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)

  /** Only the side facing you can be read, focused or clicked. */
  const turned = () => {
    const odd = !!(s.side % 2)
    const f = card.current?.children as HTMLCollectionOf<HTMLElement> | undefined
    if (!f) return
    f[0].inert = odd
    f[1].inert = !odd
    onFlipRef.current?.(odd ? 'back' : 'front')
  }
  const flip = () => {
    s.side += s.side % 2 ? -1 : 1
    turned()
    wake()
  }

  useEffect(wake, [color, bandText, length, width])

  useEffect(() => {
    const el = card.current
    if (!el || !enabled) return
    let sx = 0
    let sy = 0
    let timer = 0
    const eat = (e: Event) => {
      e.preventDefault()
      e.stopPropagation()
    }
    const down = (e: globalThis.PointerEvent) => {
      if (e.button || (e.target as Element).closest('input,textarea,select,[contenteditable]')) return
      const c = ref.current!.getBoundingClientRect()
      const dx = e.clientX - c.left - s.x[M]
      const dy = e.clientY - c.top - s.y[M]
      const a = Math.atan2(s.x[M + 1] - s.x[M], s.y[M + 1] - s.y[M])
      s.gy = dx * Math.sin(a) + dy * Math.cos(a)
      s.gx = dx * Math.cos(a) - dy * Math.sin(a)
      s.held = true
      s.moved = false
      sx = e.clientX
      sy = e.clientY
      el.style.cursor = 'grabbing'
      wake()
    }
    const move = (e: globalThis.PointerEvent) => {
      if (s.held && Math.hypot(e.clientX - sx, e.clientY - sy) > 5) s.moved = true
    }
    const up = (e: globalThis.PointerEvent) => {
      if (!s.held) return
      s.held = false
      el.style.cursor = 'grab'
      if (s.moved) {
        // a drag must not also click whatever is printed on the card
        el.addEventListener('click', eat, { capture: true, once: true })
        timer = window.setTimeout(() => el.removeEventListener('click', eat, true), 0)
      } else if (e.type === 'pointerup' && !(e.target as Element).closest?.('a,button,label')) flip()
      wake()
    }
    const still = (e: Event) => e.preventDefault()
    el.style.cursor = 'grab'
    el.addEventListener('pointerdown', down)
    el.addEventListener('dragstart', still)
    window.addEventListener('pointermove', move, { passive: true })
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      clearTimeout(timer)
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('dragstart', still)
      el.removeEventListener('click', eat, true)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      s.held = false
      s.w = s.side = s.yaw = 0
      el.style.transform = el.style.cursor = ''
      const f = el.children as HTMLCollectionOf<HTMLElement>
      f[0].inert = false
      f[1].inert = true
    }
  }, [enabled])

  const foil = shine > 0 && enabled && (
    <span
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        opacity: shine,
        mixBlendMode: 'screen',
        backgroundImage:
          'linear-gradient(112deg,#0000 36%,#5ee7ff55 43%,#ffffffa6 49%,#ff8ae255 55%,#ffe98a33 60%,#0000 67%)',
        backgroundSize: '320% 100%',
        backgroundPosition: 'var(--s,50%) 0',
      }}
    />
  )
  const slot = (
    <span
      aria-hidden="true"
      style={{ position: 'absolute', top: HOLE - 4, left: '50%', width: 34, height: 8, marginLeft: -17, borderRadius: 4, background: '#0b0d12' }}
    />
  )
  const base: CSSProperties = { ...face, background: `linear-gradient(165deg,${color},#12141d 62%)`, color: '#fff', textAlign: 'center' }
  const initials = name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase()

  return (
    <AnticHost canvasRef={ref} bleed={[0, 60, 40, 60]} className={className} style={{ width: '100%', paddingTop: length - HOLE, ...style }}>
      <div
        ref={card}
        role="group"
        aria-label={`ID badge${children ? '' : `: ${name}, ${role}`}. Enter turns it over`}
        tabIndex={enabled ? 0 : undefined}
        onKeyDown={(e: KeyboardEvent) => {
          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault()
            flip()
          }
        }}
        style={{
          position: 'relative',
          width,
          margin: '0 auto',
          transformOrigin: `50% ${HOLE}px`,
          transformStyle: 'preserve-3d',
          userSelect: 'none',
          WebkitUserSelect: 'none',
          touchAction: 'pan-y',
          borderRadius: 16,
        }}
      >
        <div style={{ ...(children ? face : base), position: 'relative', boxShadow: '0 14px 34px #0007,inset 0 0 0 1px #ffffff2e' }}>
          {children ?? (
            <div style={{ padding: '32px 16px 18px' }}>
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.16em', textTransform: 'uppercase', opacity: 0.85 }}>{org}</div>
              <div
                style={{
                  width: '48%',
                  aspectRatio: '1',
                  margin: '14px auto 12px',
                  borderRadius: 14,
                  display: 'grid',
                  placeItems: 'center',
                  fontSize: 30,
                  fontWeight: 800,
                  background: photo ? `center/cover url(${JSON.stringify(photo)})` : '#ffffff24',
                  boxShadow: 'inset 0 0 0 1px #ffffff40',
                }}
              >
                {!photo && initials}
              </div>
              <div style={{ fontSize: 18, fontWeight: 800, lineHeight: 1.15, overflowWrap: 'anywhere' }}>{name}</div>
              <div style={{ fontSize: 12.5, marginTop: 5, opacity: 0.75, overflowWrap: 'anywhere' }}>{role}</div>
            </div>
          )}
          {slot}
          {foil}
        </div>
        <div ref={hide} style={{ ...base, position: 'absolute', inset: 0, transform: 'rotateY(180deg)', boxShadow: 'inset 0 0 0 1px #ffffff2e' }}>
          {back ?? (
            <div style={{ height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 12, padding: '30px 22px 18px', boxSizing: 'border-box' }}>
              <div style={{ fontSize: 20, fontWeight: 800 }}>{org}</div>
              <div
                style={{
                  height: 46,
                  borderRadius: 6,
                  border: '7px solid #fff',
                  background: 'repeating-linear-gradient(90deg,#111 0 2px,#fff 2px 3px,#111 3px 4px,#fff 4px 7px,#111 7px 10px,#fff 10px 12px)',
                }}
              />
              <div style={{ fontSize: 11, opacity: 0.7 }}>If found, please return to {org}.</div>
            </div>
          )}
          {slot}
          {foil}
        </div>
      </div>
    </AnticHost>
  )
}
