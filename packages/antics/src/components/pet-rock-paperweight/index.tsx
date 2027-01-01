import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { clamp, rand, useEnabled, useReducedMotion, type AnticProps } from '../../core'

export interface PetRockPaperweightProps extends AnticProps {
  /** The area with your cards. */
  children: ReactNode
  /** The rock's name, written on its box. */
  name?: string
  /** Colour of the rock. */
  rockColor?: string
  /** Colour of the cardboard box. */
  boxColor?: string
  /** Width of the rock, in px. Default 84. */
  size?: number
  /** Which elements are light enough to blow about. */
  selector?: string
  /** How strongly cards catch the wind of a fast cursor. Default 1. */
  breeze?: number
  /** Change this to send a gust of wind through the cards. */
  gustKey?: unknown
  /** The rock was put on a card, or taken off (`null`). */
  onPlace?: (card: HTMLElement | null) => void
  className?: string
  style?: CSSProperties
}

interface Card {
  el: HTMLElement
  /** Home box inside the area. */
  l: number
  t: number
  w: number
  h: number
  x: number
  y: number
  a: number
  vx: number
  vy: number
  va: number
}

/**
 * A pet rock with googly eyes. It needs nothing and does nothing, except hold
 * things down: your cards flap about when the wind catches them, and the one
 * with the rock on it does not. Stroke it to make it blush, and drag it back
 * to its box when you are done.
 */
export function PetRockPaperweight({
  children,
  name = 'Doug',
  rockColor = '#8d93a3',
  boxColor = '#c99a63',
  size = 84,
  selector = '[data-paper]',
  breeze = 1,
  gustKey,
  onPlace,
  className,
  style,
  ...schedule
}: PetRockPaperweightProps) {
  const enabled = useEnabled(schedule)
  const reduced = useReducedMotion()
  const host = useRef<HTMLDivElement | null>(null)
  const page = useRef<HTMLDivElement | null>(null)
  const onPlaceRef = useRef(onPlace)
  onPlaceRef.current = onPlace
  const rock = useRef<HTMLDivElement | null>(null)
  const nest = useRef<HTMLDivElement | null>(null)
  const s = useRef({
    x: 0,
    y: 0,
    tx: 0,
    ty: 0,
    vx: 0,
    vy: 0,
    lift: 0,
    home: true,
    held: false,
    gx: 0,
    gy: 0,
    cards: [] as Card[],
    on: null as HTMLElement | null,
    px: -1e4,
    py: -1e4,
    raf: 0,
    last: 0,
    joy: 0,
    rub: 0,
    gust: gustKey,
  }).current
  const H = size * 0.74

  /** The rock's place in its box: only the eyes look out. */
  const nook = () => {
    const a = host.current?.getBoundingClientRect()
    const b = nest.current?.getBoundingClientRect()
    return a && b ? { x: b.left - a.left + b.width / 2, y: b.top - a.top - size * 0.08 } : { x: 0, y: 0 }
  }
  const measure = () => {
    const area = host.current
    const root = page.current
    if (!area || !root) return
    const at = area.getBoundingClientRect()
    const found = [...root.querySelectorAll<HTMLElement>(selector)]
    s.cards = found.slice(0, 24).map((el) => {
      const c = s.cards.find((o) => o.el === el)
      const r = el.getBoundingClientRect()
      if (c) {
        // take off what the wind has added
        c.w = el.offsetWidth
        c.h = el.offsetHeight
        if (Math.abs(c.x) + Math.abs(c.y) + Math.abs(c.a) < 0.01) {
          c.l = r.left - at.left
          c.t = r.top - at.top
        }
        return c
      }
      return { el, l: r.left - at.left, t: r.top - at.top, w: r.width, h: r.height, x: 0, y: 0, a: 0, vx: 0, vy: 0, va: 0 }
    })
  }

  const paint = () => {
    const el = rock.current
    if (!el) return
    const up = s.lift * 13
    el.style.transform = `translate(${(s.x - size / 2).toFixed(1)}px,${(s.y - H / 2 - up).toFixed(1)}px) rotate(${clamp(s.vx * 0.012, -14, 14).toFixed(1)}deg)`
    el.style.zIndex = s.home && !s.held ? '3' : '6'
    // eyes follow the cursor
    const dx = s.px - s.x
    const dy = s.py - s.y + H * 0.1
    const far = s.px < -1e3 ? 0 : Math.min(1, Math.hypot(dx, dy) / 60)
    const a = Math.atan2(dy, dx)
    el.style.setProperty('--ex', `${(Math.cos(a) * far * 3.6).toFixed(2)}px`)
    el.style.setProperty('--ey', `${(Math.sin(a) * far * 3.6).toFixed(2)}px`)
    el.style.setProperty('--joy', s.joy.toFixed(2))
    el.style.setProperty('--shade', `translate(${(up * 0.4).toFixed(1)}px,${up.toFixed(1)}px)`)
  }

  const step = (now: number) => {
    const dt = clamp((now - s.last) / 1000, 0.001, 0.033)
    s.last = now
    let busy = s.held
    // heavy: it trails behind the hand
    const k = s.held ? 260 : 190
    s.vx += ((s.tx - s.x) * k - s.vx * (s.held ? 24 : 26)) * dt
    s.vy += ((s.ty - s.y) * k - s.vy * (s.held ? 24 : 26)) * dt
    s.x += s.vx * dt
    s.y += s.vy * dt
    const was = s.lift
    s.lift = clamp(s.lift + (s.held ? 7 : -9) * dt, 0, 1)
    if (was > 0 && !s.lift) thud()
    s.joy = Math.max(0, s.joy - dt * 0.45)
    s.rub = Math.max(0, s.rub - dt * 60)
    if (Math.hypot(s.vx, s.vy) > 1 || Math.hypot(s.tx - s.x, s.ty - s.y) > 0.3 || s.lift || s.joy) busy = true
    for (const c of s.cards) {
      const pinned = c.el === s.on
      const stiff = pinned ? 420 : 46
      const damp = pinned ? 34 : 5.2
      c.vx += (-c.x * stiff - c.vx * damp) * dt
      c.vy += (-c.y * stiff - c.vy * damp) * dt
      c.va += (-c.a * stiff - c.va * damp) * dt
      c.x += c.vx * dt
      c.y += c.vy * dt
      c.a += c.va * dt
      const moving = Math.abs(c.x) + Math.abs(c.y) + Math.abs(c.a) + (Math.abs(c.vx) + Math.abs(c.vy) + Math.abs(c.va)) / 20 > 0.08
      if (moving) busy = true
      else c.x = c.y = c.a = c.vx = c.vy = c.va = 0
      c.el.style.translate = moving ? `${c.x.toFixed(2)}px ${c.y.toFixed(2)}px` : ''
      c.el.style.rotate = moving ? `${c.a.toFixed(3)}deg` : ''
    }
    paint()
    s.raf = busy ? requestAnimationFrame(loop) : 0
  }
  const stepRef = useRef(step)
  stepRef.current = step
  const loop = (t: number) => stepRef.current(t)
  const wake = () => {
    if (reduced) {
      s.x = s.tx
      s.y = s.ty
      s.vx = s.vy = s.lift = 0
      paint()
      return
    }
    if (s.raf) return
    s.last = performance.now()
    s.raf = requestAnimationFrame(loop)
  }

  /** It lands. Whatever is underneath feels it. */
  const thud = () => {
    const el = rock.current
    if (!el) return
    ;(el.firstElementChild as HTMLElement).animate([{ transform: 'scale(1.12,.84)' }, { transform: 'scale(.97,1.05)' }, { transform: 'none' }], { duration: 260, easing: 'ease-out' })
    for (const c of s.cards) {
      const d = Math.hypot(c.l + c.w / 2 - s.x, c.t + c.h / 2 - s.y)
      const side = (s.x - c.l - c.w / 2) / c.w
      if (c.el === s.on) {
        c.vy += 190
        c.va += clamp(side, -0.5, 0.5) * 70
      } else if (!s.home) {
        c.vy -= 4200 / (d + 40)
        c.va += rand(-1, 1) * (2600 / (d + 40))
      }
    }
    if (s.home) return
    // dust
    for (const dust of el.querySelectorAll<HTMLElement>('[data-dust]')) {
      const side = Number(dust.dataset.dust)
      dust.animate([{ transform: 'translate(0,0) scale(.3)', opacity: 0.75 }, { transform: `translate(${side * rand(24, 46)}px,${rand(-14, -2)}px) scale(1.3)`, opacity: 0 }], { duration: 520, easing: 'ease-out' })
    }
  }

  const settle = () => {
    s.held = false
    const n = nook()
    // near the box, or shoved against the edge: it hops back in
    const area = host.current
    const near = Math.hypot(s.tx - n.x, s.ty - n.y) < size * 0.95
    const out = !area || s.tx < 6 || s.ty < 6 || s.tx > area.offsetWidth - 6 || s.ty > area.offsetHeight - 6
    s.home = near || out
    if (s.home) {
      s.tx = n.x
      s.ty = n.y
    }
    const under = s.home ? undefined : s.cards.find((c) => s.tx > c.l - 8 && s.tx < c.l + c.w + 8 && s.ty + H * 0.2 > c.t && s.ty < c.t + c.h + 4)
    const next = under?.el ?? null
    if (next !== s.on) {
      s.on?.removeAttribute('data-weighted')
      next?.setAttribute('data-weighted', '')
      s.on = next
      onPlaceRef.current?.(next)
    }
    if (rock.current) rock.current.style.cursor = 'grab'
    wake()
  }

  useEffect(() => {
    const area = host.current
    if (!enabled || !area) return
    const layout = () => {
      if (!area.offsetWidth) return
      measure()
      if (s.home) {
        const n = nook()
        s.x = s.tx = n.x
        s.y = s.ty = n.y
      } else {
        s.x = s.tx = Math.min(s.tx, area.offsetWidth - 10)
        s.y = s.ty = Math.min(s.ty, area.offsetHeight - 10)
      }
      paint()
    }
    layout()
    const ro = new ResizeObserver(layout)
    ro.observe(area)
    const move = (e: globalThis.PointerEvent) => {
      const r = area.getBoundingClientRect()
      const x = e.clientX - r.left
      const y = e.clientY - r.top
      const dx = s.px < -1e3 ? 0 : x - s.px
      const dy = s.px < -1e3 ? 0 : y - s.py
      s.px = x
      s.py = y
      if (s.held) {
        s.tx = clamp(x - s.gx, 0, area.offsetWidth)
        s.ty = clamp(y - s.gy, 0, area.offsetHeight)
        return wake()
      }
      const speed = Math.hypot(dx, dy)
      // stroking: back and forth over the rock without pressing
      if (Math.hypot(x - s.x, y - s.y) < size * 0.55) {
        s.rub += Math.min(speed, 30)
        if (s.rub > 130) {
          if (s.joy < 0.3 && !reduced) love()
          s.joy = 1
          if (!reduced) wake()
        }
      } else if (speed > 7 && breeze && !reduced && x > -20 && y > -20 && x < r.width + 20 && y < r.height + 20) {
        // a quick cursor makes wind
        for (const c of s.cards) {
          const ex = c.l + c.w / 2 - x
          const ey = c.t + c.h / 2 - y
          const near = Math.exp(-(ex * ex + ey * ey) / 26000) * breeze * (c.el === s.on ? 0 : 1)
          if (near < 0.04) continue
          c.vx += clamp(dx, -60, 60) * near * 2.1
          c.vy += (clamp(dy, -60, 60) * 1.5 - speed * 0.5) * near
          c.va += clamp(dx, -60, 60) * near * (ey > 0 ? -0.8 : 0.8)
        }
        wake()
      }
      if (!s.raf) paint()
    }
    const up = () => s.held && settle()
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      ro.disconnect()
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      cancelAnimationFrame(s.raf)
      s.raf = 0
      s.held = false
      s.home = true
      s.on?.removeAttribute('data-weighted')
      s.on = null
      for (const c of s.cards) c.el.style.translate = c.el.style.rotate = ''
      s.cards = []
    }
  }, [enabled, selector, size, breeze, reduced])

  // a gust from code: everything that is not weighed down takes off
  useEffect(() => {
    if (s.gust === gustKey) return
    s.gust = gustKey
    if (!enabled || reduced) return
    s.cards.forEach((c, i) => {
      if (c.el === s.on) return
      c.vx += rand(300, 560)
      c.vy -= rand(260, 520)
      c.va += rand(60, 150) * (i % 2 ? 1 : -1)
    })
    wake()
  }, [gustKey])

  const love = () => {
    for (const heart of rock.current?.querySelectorAll<HTMLElement>('[data-heart]') ?? []) {
      const side = Number(heart.dataset.heart)
      heart.animate([{ transform: 'translateY(0) scale(.2)', opacity: 0 }, { transform: `translate(${side * 10}px,-24px) scale(1.1)`, opacity: 1, offset: 0.35 }, { transform: `translate(${side * 22}px,-62px) scale(.9)`, opacity: 0 }], { duration: 1100, delay: Math.abs(side) * 90, easing: 'ease-out' })
    }
  }
  const down = (e: PointerEvent) => {
    if (e.button) return
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).focus({ preventScroll: true })
    measure()
    const r = host.current!.getBoundingClientRect()
    s.gx = e.clientX - r.left - s.x
    s.gy = e.clientY - r.top - s.y
    s.tx = s.x
    s.ty = s.y
    s.held = true
    if (rock.current) rock.current.style.cursor = 'grabbing'
    wake()
  }
  const key = (e: KeyboardEvent) => {
    const dir = { ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -24], ArrowDown: [0, 24] }[e.key]
    const area = host.current
    if (dir && area) {
      measure()
      s.tx = clamp(s.tx + dir[0], 8, area.offsetWidth - 8)
      s.ty = clamp(s.ty + dir[1], 8, area.offsetHeight - 8)
      s.lift = 0.6
      settle()
    } else if (e.key === 'Enter' || e.key === ' ') {
      s.joy = 1
      if (!reduced) love()
      wake()
    } else return
    e.preventDefault()
  }

  const bw = size * 1.36
  const bh = size * 0.62
  const eye = (cx: number) => (
    <g key={cx}>
      <circle cx={cx} cy="33" r="10.5" fill="#fff" stroke="#0003" />
      <circle cx={cx} cy="33" r="5.2" fill="#15161c" style={{ transform: 'translate(var(--ex,0),var(--ey,0))' }} />
      <circle cx={cx - 3} cy="29" r="1.8" fill="#fff" />
      {/* happy eyes close */}
      <g style={{ opacity: 'clamp(0,calc((var(--joy,0) - .25)*8),1)' }}>
        <circle cx={cx} cy="33" r="11.2" fill={rockColor} />
        <path d={`M${cx - 7} 35q7 -9 14 0`} fill="none" stroke="#2a2c36" strokeWidth="2.6" strokeLinecap="round" />
      </g>
    </g>
  )
  return (
    <div ref={host} className={className} data-antic="" style={{ position: 'relative', ...style }}>
      <div ref={page}>{children}</div>
      {enabled && (
        <>
          {/* the box: back flaps behind the rock, the front over it */}
          <div aria-hidden="true" style={{ position: 'absolute', right: 6, bottom: 0, width: bw, height: bh, zIndex: 2, pointerEvents: 'none' }}>
            <span style={{ position: 'absolute', left: 2, right: 2, top: -bh * 0.18, height: bh * 0.5, background: `linear-gradient(#0008,#0006),${boxColor}` }} />
            <span style={{ position: 'absolute', left: -bw * 0.13, top: -bh * 0.17, width: bw * 0.2, height: bh * 0.2, background: `linear-gradient(#fff3,#0002),${boxColor}`, transform: 'skewY(24deg)' }} />
            <span style={{ position: 'absolute', right: -bw * 0.13, top: -bh * 0.17, width: bw * 0.2, height: bh * 0.2, background: `linear-gradient(#0002,#0004),${boxColor}`, transform: 'skewY(-24deg)' }} />
          </div>
          <div
            ref={rock}
            role="button"
            tabIndex={0}
            aria-label={`${name}, a pet rock. Arrow keys move it, Enter strokes it`}
            onPointerDown={down}
            onKeyDown={key}
            style={{ position: 'absolute', left: 0, top: 0, width: size, height: H, cursor: 'grab', touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', outlineOffset: 4, borderRadius: size / 2 }}
          >
            <div style={{ position: 'absolute', inset: 0, transformOrigin: '50% 100%' }}>
              <svg viewBox="0 0 100 74" width="100%" height="100%" aria-hidden="true" style={{ overflow: 'visible', display: 'block' }}>
                <ellipse cx="50" cy="71" rx="45" ry="5.5" fill="#000" opacity=".35" style={{ transform: 'var(--shade)' }} />
                <path d="M5 57Q1 38 15 23 27 5 50 4q26-2 38 18 11 17 8 36-2 13-18 14H24Q8 72 5 57z" fill={rockColor} />
                <path d="M5 57Q1 38 15 23 27 5 50 4q14-1 24 5-26 0-38 18-12 17-8 45h-4Q8 72 5 57z" fill="#fff" opacity=".2" />
                <path d="M96 58q-2 13-18 14H24q-9 0-14-5 36 4 56-10 20-13 22-35 11 17 8 36z" fill="#14162a" opacity=".24" />
                <path d="M70 13l5 6M79 20l2 4M20 47l4 3M76 56h6M34 11l-5 4" stroke="#14162a" strokeWidth="1.8" strokeLinecap="round" opacity=".3" />
                <ellipse cx="22" cy="49" rx="7" ry="4" fill="#ff6f91" style={{ opacity: 'calc(var(--joy,0)*.75)' }} />
                <ellipse cx="76" cy="49" rx="7" ry="4" fill="#ff6f91" style={{ opacity: 'calc(var(--joy,0)*.75)' }} />
                {eye(36)}
                {eye(62)}
                <path d="M43 51q6 5 12 0" fill="none" stroke="#2a2c36" strokeWidth="2.6" strokeLinecap="round" />
              </svg>
            </div>
            {[-2, -1, 1, 2].map((d) => (
              <span key={d} data-dust={d / 1.5} aria-hidden="true" style={{ position: 'absolute', bottom: -2, left: d < 0 ? '10%' : '78%', width: 13, height: 13, borderRadius: '50%', background: '#c9c4b8', opacity: 0, pointerEvents: 'none' }} />
            ))}
            {[-1, 0.2, 1.4].map((d) => (
              <svg key={d} data-heart={d} aria-hidden="true" viewBox="0 0 20 18" style={{ position: 'absolute', left: 'calc(50% - 9px)', top: -8, width: 18, opacity: 0, pointerEvents: 'none' }}>
                <path fill="#ff5d84" d="M10 18C-6 7 3-4 10 4 17-4 26 7 10 18z" />
              </svg>
            ))}
          </div>
          <div
            ref={nest}
            aria-hidden="true"
            style={{ position: 'absolute', right: 6, bottom: 0, width: bw, height: bh, zIndex: 4, boxSizing: 'border-box', display: 'grid', placeItems: 'center', pointerEvents: 'none', borderRadius: '0 0 4px 4px', color: '#3d2a14', font: `800 ${size * 0.2}px/1 "Marker Felt","Bradley Hand","Comic Sans MS",cursive`, background: `linear-gradient(90deg,#fff2,#fff0 30% 80%,#0002),linear-gradient(#0003,#0000 14%),${boxColor}`, boxShadow: '0 8px 16px #0006' }}
          >
            <span style={{ transform: 'rotate(-3deg)', maxWidth: '92%', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', padding: 3 }}>{name}</span>
          </div>
        </>
      )}
    </div>
  )
}
