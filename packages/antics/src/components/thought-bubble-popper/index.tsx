import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { AnticHost, TAU, clamp, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'

export interface ThoughtBubblePopperProps extends AnticProps {
  /** Titles of the reasoning steps so far. Add to the end as they arrive. */
  steps: readonly string[]
  /** The answer has begun: show `children`. */
  done?: boolean
  children?: ReactNode
  /** Height of the area while thinking, in px. Default 290. */
  height?: number
  /** Size of a bubble in px. Default 104. */
  bubbleSize?: number
  /** Tints of the bubbles, in turn. */
  colors?: readonly string[]
  /** How fast bubbles rise and sway. Default 1. */
  float?: number
  /** Text of the empty tray. */
  keepLabel?: string
  onKeep?: (step: string, index: number) => void
  /** Accessible name of the thinking status. Default "Thinking". */
  label?: string
  className?: string
  style?: CSSProperties
}

interface Bubble {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  /** Size from 0 to 1 as it is blown, and a wobble: squash and its speed. */
  grow: number
  sq: number
  dsq: number
}

const COLORS = ['#7cc7ff', '#ff9ad5', '#b9a2ff', '#8df0c8']
const TRAY = 54
const AIR = 40 // canvas reach around the area, for the drops
const { min, max, hypot, sin, cos } = Math

/**
 * Reasoning steps as soap bubbles: pop them, throw them, or drop them in the
 * tray to keep. They are real buttons, so keys and screen readers work too.
 */
export function ThoughtBubblePopper({
  steps,
  done = false,
  children,
  height = 290,
  bubbleSize = 104,
  colors = COLORS,
  float = 1,
  keepLabel = 'Drop a thought here to keep it',
  onKeep,
  label = 'Thinking',
  className,
  style,
  ...schedule
}: ThoughtBubblePopperProps) {
  const enabled = useEnabled(schedule)
  /** What became of each step: undefined while it floats, then popped or kept. */
  const [fate, setFate] = useState<Record<number, 'popped' | 'kept'>>({})
  const [over, setOver] = useState(false)
  const s = useRef({ all: [] as (Bubble | undefined)[], held: -1, gx: 0, gy: 0, moved: 0, sx: 0, sy: 0, over: false, drops: [] as (number | string)[][], count: 0, wasDone: done, began: false }).current
  const els = useRef<(HTMLButtonElement | null)[]>([])
  const box = useRef<HTMLDivElement>(null)
  const focused = useRef(-1)
  const reach = (step: string) => (bubbleSize + min(26, step.length * 0.7)) / 2
  const tint = (i: number) => colors[i % colors.length] || COLORS[0]

  // fewer steps than before means a new run of thought
  useEffect(() => {
    if (steps.length < s.count) {
      s.all.length = 0
      setFate({})
    }
    s.count = steps.length
  }, [steps.length])

  // The focused bubble is gone: move on to the next one, or to the area (then the answer) if none is left.
  useEffect(() => {
    const i = focused.current
    if (i < 0 || document.activeElement !== document.body) return
    focused.current = -1
    const all = els.current
    // a bubble that has not been drawn yet is hidden and cannot take focus
    const next = [...all.slice(i), ...all.slice(0, i).reverse()].find((el) => el?.style.visibility === 'visible')
    ;(next ?? box.current)?.focus({ preventScroll: true })
  }, [fate, done, steps.length])

  const burst = (i: number) => {
    const b = s.all[i]
    if (!b) return
    for (let k = 0; k < 16 && s.drops.length < 70; k++) {
      const a = (k / 16) * TAU + rand(-0.1, 0.1)
      const v = rand(60, 210)
      s.drops.push([b.x + cos(a) * b.r, b.y + sin(a) * b.r, cos(a) * v, sin(a) * v, rand(1.4, 3.6), rand(0.35, 0.6), tint(i)])
    }
    s.drops.push([b.x, b.y, 0, 0, -b.r, 0.28, tint(i)]) // the ring it leaves
    s.all[i] = undefined
  }
  const settle = (i: number, how: 'popped' | 'kept') => {
    if (how === 'popped') burst(i)
    else {
      s.all[i] = undefined
      onKeep?.(steps[i], i)
    }
    setFate((f) => ({ ...f, [i]: how }))
    wake()
  }

  const draw = ({ ctx, w, h, dt, t, pointer, reduced }: Frame) => {
    const W = w - AIR * 2
    ctx.clearRect(0, 0, w, h)
    const floor = height - TRAY - 12
    if (done && !s.wasDone) for (let i = 0; i < s.all.length; i++) burst(i)
    s.wasDone = done
    if (reduced) s.drops.length = 0

    if (!done) {
      steps.forEach((step, i) => {
        if (!s.all[i] && !fate[i]) s.all[i] = s.began
            ? { x: 26, y: floor + 26, vx: rand(120, 260), vy: -170, r: reach(step), grow: 0.1, sq: 0, dsq: 0 }
            : { x: W * rand(0.2, 0.8), y: floor * 0.6, vx: 0, vy: 0, r: reach(step), grow: 1, sq: 0.1, dsq: 0 } // already there at the start
      })
      s.began = true
      let row = 0
      const live = s.all.filter(Boolean) as Bubble[]
      s.all.forEach((b, i) => {
        const el = els.current[i]
        if (!b || !el) return
        b.r = reach(steps[i])
        const r = b.r
        b.grow = min(1, b.grow + dt * 1.5)
        const held = s.held === i
        const lo = r + 2
        if (held) {
          const nx = clamp(pointer.x - AIR + s.gx, 10, W - 10)
          const ny = clamp(pointer.y - AIR + s.gy, 10, height - 14)
          b.dsq += clamp(hypot(nx - b.x, ny - b.y) * 0.05, 0, 1.6)
          b.x = nx
          b.y = ny
          b.vx = b.vy = 0
          const inTray = ny > floor + 8
          if (inTray !== s.over) setOver((s.over = inTray))
        } else if (reduced) {
          // rows, newest last
          const cols = max(1, Math.floor(W / (r * 2 + 4)))
          b.x = r + 4 + (row % cols) * (r * 2 + 4)
          b.y = min(floor - r, r + 2 + Math.floor(row / cols) * (r + 20))
          row++
        } else {
          b.vy += (-70 * float - b.vy * 0.9) * dt
          b.vx += (sin(t * 0.8 + i * 2.3) * 34 * float - b.vx * 0.8) * dt
          b.x += b.vx * dt
          b.y += b.vy * dt
          if (b.x < lo || b.x > W - lo) {
            b.x = clamp(b.x, lo, max(lo, W - lo))
            b.vx *= -0.6
            b.dsq += min(3, Math.abs(b.vx) * 0.02)
          }
          if (b.y < lo) {
            b.y = lo
            b.vy *= -0.45
          }
          b.y = min(b.y, height - 14)
          if (b.grow === 1 && b.y > floor - r) {
            b.y += (floor - r - b.y) * min(1, dt * 6)
            b.vy = min(b.vy, 0)
          }
          for (const o of live) {
            if (o === b || o === s.all[s.held]) continue
            const dx = b.x - o.x
            const dy = b.y - o.y
            const d = hypot(dx, dy) || 1
            const gap = (r * b.grow + o.r * o.grow) * 0.97 - d
            if (gap <= 0) continue
            // soft skins: they press apart rather than knock
            b.vx += (dx / d) * gap * 26 * dt * 4
            b.vy += (dy / d) * gap * 26 * dt * 4
          }
        }
        if (reduced) b.sq = 0
        else {
          b.dsq += (-150 * b.sq - 5 * b.dsq) * dt
          b.sq = clamp(b.sq + b.dsq * dt, -0.2, 0.2)
        }
        const k = b.grow * (2 - b.grow)
        el.style.width = el.style.height = `${r * 2}px`
        el.style.transform = `translate(${(b.x - r).toFixed(1)}px,${(b.y - r).toFixed(1)}px) scale(${(k * (1 + b.sq)).toFixed(3)},${(k * (1 - b.sq)).toFixed(3)})`
        el.style.visibility = 'visible'
        el.style.zIndex = held ? '3' : '1'
      })

      /* the thinking dots the bubbles come from */
      const c = AIR + height - TRAY / 2
      for (let i = 0; i < 3; i++) {
        const up = reduced ? 0 : max(0, sin(t * 5 - i * 0.7)) * 6
        ctx.fillStyle = tint(i)
        ctx.beginPath()
        ctx.arc(AIR + 10 + i * 16, c - up, 5.5, 0, TAU)
        ctx.fill()
      }
    }

    s.drops = s.drops.filter((d) => {
      const p = d as number[]
      p[5] -= dt
      if (p[5] <= 0) return false
      ctx.fillStyle = ctx.strokeStyle = d[6] as string
      if (p[4] < 0) {
        const k = 1 - p[5] / 0.28
        ctx.globalAlpha = (1 - k) * 0.8
        ctx.lineWidth = 3 * (1 - k) + 0.5
        ctx.beginPath()
        ctx.arc(p[0] + AIR, p[1] + AIR, -p[4] * (1 + k * 0.28), 0, TAU)
        ctx.stroke()
        return true
      }
      p[3] += 420 * dt
      p[0] += p[2] * dt
      p[1] += p[3] * dt
      ctx.globalAlpha = min(1, p[5] * 4)
      ctx.beginPath()
      ctx.arc(p[0] + AIR, p[1] + AIR, p[4], 0, TAU)
      ctx.fill()
      return true
    })
    ctx.globalAlpha = 1
    return !reduced && (!done || s.drops.length > 0)
  }
  const { ref, wake } = useAnticCanvas(draw, true)

  /* one press: a tap pops, a drag carries */
  const down = (e: ReactPointerEvent, i: number) => {
    const b = s.all[i]
    if (!b || e.button || !enabled) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const r = ref.current!.getBoundingClientRect()
    s.held = i
    s.gx = b.x + AIR - (e.clientX - r.left)
    s.gy = b.y + AIR - (e.clientY - r.top)
    s.sx = e.clientX
    s.sy = e.clientY
    s.moved = 0
    b.dsq += 2.4
    wake()
  }
  const move = (e: ReactPointerEvent) => {
    if (s.held >= 0) s.moved = max(s.moved, hypot(e.clientX - s.sx, e.clientY - s.sy))
  }
  const speed = useRef({ x: 0, y: 0, t: 0, vx: 0, vy: 0 }).current
  const track = (e: ReactPointerEvent) => {
    const ms = max(8, e.timeStamp - speed.t)
    speed.vx = speed.vx * 0.6 + (((e.clientX - speed.x) / ms) * 1000) * 0.4
    speed.vy = speed.vy * 0.6 + (((e.clientY - speed.y) / ms) * 1000) * 0.4
    speed.x = e.clientX
    speed.y = e.clientY
    speed.t = e.timeStamp
    move(e)
  }
  const up = (e: ReactPointerEvent, i: number) => {
    if (s.held !== i) return
    s.held = -1
    const b = s.all[i]
    if (s.over) {
      setOver((s.over = false))
      return settle(i, 'kept')
    }
    if (!b) return
    if (s.moved < 6 && e.type === 'pointerup') return settle(i, 'popped')
    const fresh = e.timeStamp - speed.t < 60
    b.vx = fresh ? clamp(speed.vx * 0.8, -700, 700) : 0
    b.vy = fresh ? clamp(speed.vy * 0.8, -700, 700) : 0
    wake()
  }

  const kept = steps.map((step, i) => ({ step, i })).filter(({ i }) => fate[i] === 'kept')
  const chip = (i: number): CSSProperties => ({
    padding: '5px 11px',
    borderRadius: 14,
    fontSize: 12.5,
    lineHeight: 1.3,
    whiteSpace: 'nowrap',
    background: `color-mix(in srgb,${tint(i)} 26%,#0000)`,
    boxShadow: `inset 0 0 0 1px ${tint(i)}`,
  })
  return (
    <AnticHost canvasRef={ref} bleed={AIR} className={className} style={{ ...(!done && { height, userSelect: 'none', WebkitUserSelect: 'none' }), ...style }}>
      <div ref={box} tabIndex={-1} role={done ? undefined : 'group'} aria-label={done ? undefined : label} style={{ outline: 'none' }}>
        {done ? (
          <>
            {kept.length > 0 && (
              <details style={{ marginBottom: 10 }}>
                <summary style={{ ...chip(kept[0].i), display: 'inline-block', cursor: 'pointer' }}>
                  {kept.length} {kept.length > 1 ? 'thoughts' : 'thought'} kept
                </summary>
                <ul style={{ margin: '8px 0 0', paddingLeft: 20, fontSize: 13, lineHeight: 1.6 }}>
                  {kept.map(({ step, i }) => (
                    <li key={i}>{step}</li>
                  ))}
                </ul>
              </details>
            )}
            {children}
          </>
        ) : (
          <>
            <div role="status" aria-label={label} style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' }}>
              {label}: {steps[steps.length - 1]}
            </div>
            <div
              style={{
                position: 'absolute',
                left: 58,
                right: 0,
                bottom: 0,
                height: TRAY,
                boxSizing: 'border-box',
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                padding: '0 10px',
                overflow: 'auto hidden',
                borderRadius: 16,
                fontSize: 12.5,
                border: `2px dashed ${over ? tint(0) : 'rgba(140,155,190,.45)'}`,
                background: over ? `color-mix(in srgb,${tint(0)} 18%,#0000)` : 'rgba(140,155,190,.07)',
                transition: 'background .15s',
              }}
            >
              {kept.map(({ step, i }) => (
                <span key={i} style={chip(i)}>
                  {step}
                </span>
              ))}
              {!kept.length && <span style={{ opacity: 0.65 }}>{keepLabel}</span>}
            </div>
            {steps.map(
              (step, i) =>
                !fate[i] && (
                  <button
                    key={i}
                    type="button"
                    ref={(el) => {
                      els.current[i] = el
                    }}
                    aria-label={`${step}. Enter pops it, K keeps it`}
                    onFocus={() => {
                      focused.current = i
                    }}
                    onBlur={(e) => {
                      // still the active element when only the window lost focus
                      if (document.activeElement !== e.currentTarget) focused.current = -1
                    }}
                    onPointerDown={(e) => down(e, i)}
                    onPointerMove={track}
                    onPointerUp={(e) => up(e, i)}
                    onPointerCancel={(e) => up(e, i)}
                    onKeyDown={(e: KeyboardEvent) => {
                      const how = e.key === 'Enter' || e.key === ' ' ? 'popped' : e.key.toLowerCase() === 'k' ? 'kept' : null
                      if (!how || !enabled) return
                      e.preventDefault()
                      // a held key must not run through the bubbles as focus moves on
                      if (!e.repeat) settle(i, how)
                    }}
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: 0,
                      visibility: 'hidden',
                      padding: '0 13px',
                      border: 0,
                      borderRadius: '50%',
                      boxSizing: 'border-box',
                      font: '600 12.5px/1.25 system-ui,sans-serif',
                      color: 'inherit',
                      cursor: 'grab',
                      touchAction: 'none',
                      // soap film: clear in the middle, tinted towards the rim, with a window of light
                      background: `radial-gradient(ellipse 26% 15% at 30% 17%,#fffd 40%,#fff0),radial-gradient(circle at 74% 84%,#fff7,#fff0 17%),radial-gradient(circle,#0000 48%,color-mix(in srgb,${tint(i)} 38%,#0000) 82%,${tint(i)} 100%)`,
                      boxShadow: `inset 0 0 0 1.5px #fff9,inset -5px -8px 18px ${tint(i + 1)},inset 7px 5px 16px ${tint(i + 2)}`,
                    }}
                  >
                    {step}
                  </button>
                ),
            )}
          </>
        )}
      </div>
    </AnticHost>
  )
}
