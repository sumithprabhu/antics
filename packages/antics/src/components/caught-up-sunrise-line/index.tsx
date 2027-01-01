import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { clamp, useEnabled, useReducedMotion, type AnticProps } from '../../core'
import { isPrimaryPress } from '../../core/press'

export interface CaughtUpSunriseLineProps extends AnticProps {
  /** The label under the line, e.g. "You're all caught up". */
  children?: ReactNode
  /** Nothing left to read: the sun rises over the line. Turning it off sets the sun. Default `true`. */
  caughtUp?: boolean
  /** How much sun: a plain disc, a disc with rays, or longer rays and a wider glow. Default `'medium'`. */
  intensity?: 'low' | 'medium' | 'high'
  /** Where along the line the sun comes up, 0 (dawn, left) to 1 (dusk, right). Default 0.3. */
  at?: number
  /** Sun diameter in px. Default 26. */
  size?: number
  /** Sun and tint colours at dawn, noon and dusk. */
  colors?: [string, string, string]
  /** Colour of the divider line before it is tinted. */
  lineColor?: string
  className?: string
  style?: CSSProperties
}

const PAD = 24 // the sky reaches this far past each end of the line, so the glow is not cut
const RAYS = { low: 0, medium: 6, high: 10 }
const GLOW = { low: 20, medium: 32, high: 46 }
const COLORS: [string, string, string] = ['#ff9ec4', '#ffd166', '#ff6a3d']

/**
 * A feed divider with a small sun that rises over it when the user is all
 * caught up and tints the line warm. Drag the sun along the line (or use the
 * arrow keys) to move the day from dawn to dusk.
 */
export function CaughtUpSunriseLine({
  children,
  caughtUp = true,
  intensity = 'medium',
  at = 0.3,
  size = 26,
  colors = COLORS,
  lineColor = 'rgba(128,136,152,.4)',
  className,
  style,
  ...schedule
}: CaughtUpSunriseLineProps) {
  const enabled = useEnabled(schedule)
  const reduced = useReducedMotion()
  const host = useRef<HTMLDivElement | null>(null)
  const sun = useRef<HTMLDivElement | null>(null)
  const pos = useRef(at)
  const grab = useRef(0)

  const up = enabled && caughtUp
  const arc = size * 1.5 // how high the sun stands at noon
  const rays = RAYS[intensity]
  const sky = Math.ceil(arc + size / 2 + rays + 14)
  const [dawn, noon, dusk] = colors

  /** Write the sun's place and colour as CSS variables; everything else follows from them. */
  const paint = () => {
    const el = host.current
    if (!el) return
    const p = pos.current
    const st = el.style
    st.setProperty('--x', `${PAD + size / 2 + p * Math.max(0, el.clientWidth - size)}px`)
    st.setProperty('--y', `${-arc * Math.sin(Math.PI * p)}px`)
    st.setProperty('--r', `${p * 180}deg`)
    st.setProperty(
      '--c',
      p < 0.5 ? `color-mix(in oklab,${noon} ${p * 200}%,${dawn})` : `color-mix(in oklab,${dusk} ${(p - 0.5) * 200}%,${noon})`,
    )
    sun.current?.setAttribute('aria-valuenow', String(Math.round(p * 100)))
  }
  const painter = useRef(paint)
  painter.current = paint

  useEffect(() => {
    pos.current = clamp(at, 0, 1)
    paint()
  }, [at, size, dawn, noon, dusk])

  useEffect(() => {
    const el = host.current
    if (!el) return
    const ro = new ResizeObserver(() => painter.current())
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (!isPrimaryPress(e)) return
    const r = e.currentTarget.getBoundingClientRect()
    grab.current = e.clientX - (r.left + r.width / 2)
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const el = host.current
    if (!el || !up || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    const x = e.clientX - grab.current - el.getBoundingClientRect().left - size / 2
    pos.current = clamp(x / Math.max(1, el.clientWidth - size), 0, 1)
    paint()
  }
  const key = (e: KeyboardEvent) => {
    const d = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : 0
    if (!d || !up) return
    e.preventDefault()
    pos.current = clamp(pos.current + d * 0.05, 0, 1)
    paint()
  }

  const rise = reduced ? '0s' : up ? '1.5s cubic-bezier(.2,.9,.3,1.12)' : '.7s cubic-bezier(.6,0,.9,.5)'
  const fade = reduced ? 'opacity 0s' : `opacity ${up ? 1.4 : 0.6}s ease`
  const tint = 'color-mix(in oklab,var(--c) 22%,transparent)'
  const edges = `linear-gradient(90deg,#0000,#000 ${PAD * 2}px,#000 calc(100% - ${PAD * 2}px),#0000)`
  const ring = `radial-gradient(closest-side,#0000 ${size / 2 + 3}px,#000 ${size / 2 + 4}px,#0000)`

  return (
    <div ref={host} className={className} data-antic="" style={{ position: 'relative', ...style }}>
      {/* the sky: a clipped strip above the line, so the sun really comes up from behind it */}
      <div style={{ position: 'absolute', left: -PAD, right: -PAD, bottom: '100%', height: sky, overflow: 'hidden', pointerEvents: 'none' }}>
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            opacity: up ? 1 : 0,
            transition: fade,
            background: `radial-gradient(${sky * 1.7}px ${sky}px at var(--x) 100%,color-mix(in oklab,var(--c) ${GLOW[intensity]}%,transparent),#0000 70%)`,
            maskImage: edges,
            WebkitMaskImage: edges,
          }}
        />
        <div style={{ position: 'absolute', left: -size / 2, bottom: -size / 2, width: size, height: size, transform: 'translate(var(--x,0px),var(--y,0px))' }}>
          <div
            ref={sun}
            role="slider"
            aria-label="Sun: drag from dawn to dusk"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-disabled={!up}
            tabIndex={up ? 0 : -1}
            onPointerDown={down}
            onPointerMove={move}
            onKeyDown={key}
            style={{
              position: 'relative',
              width: '100%',
              height: '100%',
              borderRadius: '50%',
              // below the horizon by exactly its own height when down
              transform: up ? 'none' : `translateY(calc(${size + rays + 4}px - var(--y,0px)))`,
              transition: `transform ${rise}`,
              pointerEvents: up ? 'auto' : 'none',
              touchAction: 'none',
              cursor: 'grab',
            }}
          >
            {rays > 0 && (
              <div
                style={{
                  position: 'absolute',
                  inset: -rays - 5,
                  borderRadius: '50%',
                  opacity: 0.85,
                  background: 'repeating-conic-gradient(var(--c) 0 5deg,#0000 5deg 30deg)',
                  maskImage: ring,
                  WebkitMaskImage: ring,
                  // the rays turn as the sun comes up, and again as it is dragged through the day
                  transform: `rotate(calc(var(--r,0deg) - ${up ? 0 : 120}deg))`,
                  transition: `transform ${rise}`,
                }}
              />
            )}
            <div
              style={{
                position: 'absolute',
                inset: 0,
                borderRadius: '50%',
                background: 'radial-gradient(circle at 35% 32%,#fff9,#fff0 60%),var(--c)',
                boxShadow: `0 0 ${size * 0.6}px ${size * 0.12}px color-mix(in oklab,var(--c) 60%,transparent)`,
              }}
            />
          </div>
        </div>
      </div>
      <div style={{ position: 'relative', height: 2, borderRadius: 1, background: lineColor }}>
        <div
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: 1,
            opacity: up ? 1 : 0,
            transition: fade,
            background: `linear-gradient(90deg,${tint},var(--c) calc(var(--x) - ${PAD}px),${tint})`,
          }}
        />
      </div>
      {children}
    </div>
  )
}
