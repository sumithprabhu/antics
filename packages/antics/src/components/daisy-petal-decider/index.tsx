import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { clamp, prefersReducedMotion, useEnabled, type AnticProps } from '../../core'

export interface DaisyPetalDeciderProps extends AnticProps {
  /** A round element (avatar, spinner, icon button) that becomes the middle of the daisy. */
  children: ReactNode
  /** The two answers the petals alternate between. Falls back to the default if either is missing. Default `['Yes', 'No']`. */
  labels?: [string, string]
  /** Number of petals, 2 to 16. Leave it out and every new flower has a different number, so the answer is a surprise. */
  petals?: number
  /** Petal length in px. Default 30. */
  size?: number
  /** Petal colour. */
  color?: string
  /** Colour of the ring around the middle, and of the final answer. */
  center?: string
  /** Seconds after the last petal before a new flower grows. 0 never regrows. Default 3. */
  regrow?: number
  /** Show the current answer in a small chip under the flower. Default true. */
  showLabel?: boolean
  /** Called for each plucked petal with its answer and how many petals are left. */
  onPluck?: (label: string, left: number) => void
  /** Called with the answer of the last petal. */
  onDecide?: (label: string) => void
  className?: string
  style?: CSSProperties
}

const MAX_PETALS = 16
const DEFAULT_LABELS: [string, string] = ['Yes', 'No']

const CSS = `
.antic-daisy-p{position:absolute;left:calc(var(--antic-l)*-.27);top:calc(100% - 1px);width:calc(var(--antic-l)*.54);height:var(--antic-l);padding:0;border:0;border-radius:50%;background:linear-gradient(rgba(96,110,160,.4),transparent 62%) var(--antic-c);box-shadow:0 0 0 1px rgba(96,110,160,.32);cursor:pointer;transform-origin:50% 0;transition:scale .15s;animation:antic-daisy-g .5s cubic-bezier(.3,1.5,.5,1) backwards}
.antic-daisy-p:hover{scale:1.13}
.antic-daisy-p:focus-visible{outline:2px solid var(--antic-m);outline-offset:1px}
@keyframes antic-daisy-g{from{scale:0}}
@media (prefers-reduced-motion:reduce){.antic-daisy-p{animation:none;transition:none}}
`

/**
 * Grows a daisy around a round element. Pluck the petals one at a time and
 * they flutter down while the answer flips between two labels; the last petal
 * decides. A fresh flower then grows back.
 */
export function DaisyPetalDecider({
  children,
  labels = DEFAULT_LABELS,
  petals,
  size = 30,
  color = '#fff',
  center = '#f6c343',
  regrow = 3,
  showLabel = true,
  onPluck,
  onDecide,
  className,
  style,
  ...schedule
}: DaisyPetalDeciderProps) {
  // Data from plain JavaScript or a loading list can lack either answer.
  const answers = Array.isArray(labels) && typeof labels[0] === 'string' && typeof labels[1] === 'string' ? labels : DEFAULT_LABELS
  const enabled = useEnabled(schedule)
  const [flower, setFlower] = useState({ n: 0, round: 0 })
  /** Indices of plucked petals, in the order they went. */
  const [gone, setGone] = useState<number[]>([])
  const els = useRef<(HTMLButtonElement | null)[]>([])
  const { n, round } = flower
  const done = n > 0 && gone.length === n

  const grow = () => {
    setFlower((f) => ({ n: clamp(Math.round(petals ?? 9 + Math.random() * 5), 2, MAX_PETALS), round: f.round + 1 }))
    setGone([])
  }
  useEffect(() => {
    if (enabled) grow()
  }, [enabled, petals])
  useEffect(() => {
    if (!enabled || !done || regrow <= 0) return
    const timer = setTimeout(grow, regrow * 1000)
    return () => clearTimeout(timer)
  }, [enabled, done, regrow])

  // Keyboard users keep their place: focus moves to the next petal, and onto the new flower.
  const keys = useRef(false)
  useEffect(() => {
    if (keys.current && !done) els.current.slice(0, n).find((_, i) => !gone.includes(i))?.focus({ preventScroll: true })
  }, [gone, round])

  const on = enabled && n > 0

  const pluck = (asked: number) => {
    // a keyboard user may still be focused on a petal that is gone: take the next one
    let i = asked
    while (gone.includes(i) && gone.length < n) i = (i + 1) % n
    if (gone.includes(i)) return
    const left = n - gone.length - 1
    const label = answers[gone.length % 2]
    setGone([...gone, i])
    onPluck?.(label, left)
    if (!left) onDecide?.(label)
    const el = els.current[i]
    if (!el || !el.animate || prefersReducedMotion()) return
    // The petal lives in a rotated spoke, so turn "down the screen" into its own axes.
    const a = (i / n) * Math.PI * 2
    const cos = Math.cos(a)
    const sin = Math.sin(a)
    const side = Math.random() < 0.5 ? -1 : 1
    const at = (dx: number, dy: number, turn: number) =>
      `translate(${dx * side * cos + dy * sin}px,${dy * cos - dx * side * sin}px) rotate(${turn * side}deg)`
    el.animate(
      [
        { transform: at(0, 0, 0), opacity: 1 },
        { transform: at(16, 30, 60), opacity: 1, offset: 0.35 },
        { transform: at(-9, 62, 15), opacity: 1, offset: 0.7 },
        { transform: at(10, 92, 80), opacity: 0 },
      ],
      { duration: 1150, easing: 'cubic-bezier(.3,0,.7,.6)' },
    )
  }

  const said = gone.length ? answers[(gone.length - 1) % 2] : ''
  const next = n > gone.length ? [...Array(n).keys()].find((i) => !gone.includes(i)) : -1

  return (
    <span
      className={className}
      data-antic=""
      style={{
        position: 'relative',
        display: 'inline-flex',
        ['--antic-l' as string]: `${size}px`,
        ['--antic-c' as string]: color,
        ['--antic-m' as string]: center,
        ...style,
      }}
    >
      {on && <style>{CSS}</style>}
      {on &&
        Array.from({ length: n }, (_, i) => {
        const off = gone.includes(i)
        return (
          <span
            key={`${round}-${i}`}
            style={{
              position: 'absolute',
              left: '50%',
              top: '50%',
              width: 0,
              height: '50%',
              transformOrigin: '0 0',
              transform: `rotate(${(i / n) * 360}deg)`,
            }}
          >
            <button
              type="button"
              ref={(el) => {
                els.current[i] = el
              }}
              className="antic-daisy-p"
              aria-label="Pluck a petal"
              tabIndex={i === next ? 0 : -1}
              onClick={(e) => {
                keys.current = !e.detail // 0 when it came from Enter or Space
                pluck(i)
              }}
              onBlur={(e) => {
                if (e.relatedTarget) keys.current = false // moved on to something else
              }}
              style={{ animationDelay: `${i * 35}ms`, ...(off ? { opacity: 0, pointerEvents: 'none' } : null) }}
            />
          </span>
        )
        })}
      {on && <span aria-hidden="true" style={{ position: 'absolute', inset: -4, borderRadius: '50%', background: center }} />}
      <span style={{ position: 'relative', display: 'inline-flex' }}>{children}</span>
      {on && showLabel && (
        <span
          aria-live="polite"
          style={{
            position: 'absolute',
            left: '50%',
            top: `calc(100% + ${size + 10}px)`,
            transform: `translateX(-50%) scale(${done ? 1.18 : 1})`,
            transition: 'transform .25s cubic-bezier(.3,1.6,.5,1)',
            padding: '5px 11px',
            borderRadius: 99,
            whiteSpace: 'nowrap',
            font: '600 13px/1.2 system-ui,sans-serif',
            color: '#1b2130',
            background: done ? center : '#fff',
            boxShadow: '0 1px 3px rgba(0,0,0,.3)',
          }}
        >
          {said ? (done ? `${said}!` : `${said}…`) : `${answers[0]} or ${answers[1].toLowerCase()}?`}
        </span>
      )}
    </span>
  )
}
