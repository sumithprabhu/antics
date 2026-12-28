import { useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { clamp, prefersReducedMotion, useEnabled, useToday, type AnticProps } from '../../core'

export interface AdventDoorGridProps extends AnticProps {
  /** Doors up to and including this number can be opened. Default: today's date in December, otherwise 0. */
  day?: number
  /** How many doors. Default 24, at most 31. */
  days?: number
  /** Doors per row. Default 6. */
  columns?: number
  /** What sits behind door `n`: a tip, a sticker, a changelog item. Default: a small drawn decoration. */
  renderDoor?: (n: number) => ReactNode
  /** Doors that start open. */
  defaultOpen?: number[]
  /** Called when a door is opened. */
  onOpen?: (n: number) => void
  /** Called when someone tries a door that is still locked. */
  onLocked?: (n: number) => void
  /** Door colours, used in turn. */
  colors?: string[]
  /** Colour of the ring around today's door. */
  glow?: string
  /** Scatter the numbers like a printed calendar instead of counting in order. Default true. */
  shuffle?: boolean
  className?: string
  style?: CSSProperties
}

const SHUT = 'perspective(320px) rotateY(0deg)'
const turn = (deg: number) => `perspective(320px) rotateY(${deg}deg)`

const CSS = `
.antic-adv{display:grid;gap:6px}
.antic-adv-c{position:relative;aspect-ratio:1;min-width:0;padding:0;border:0;border-radius:6px;background:rgba(0,0,0,.42);box-shadow:inset 0 2px 6px rgba(0,0,0,.55);font:inherit;color:inherit;cursor:pointer}
.antic-adv-c:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.antic-adv-c[data-l]{cursor:not-allowed}
.antic-adv-s{position:absolute;inset:0;display:grid;place-items:center;overflow:hidden;border-radius:inherit;font-size:11px;line-height:1.15;visibility:hidden;transition:visibility 0s .45s}
.antic-adv-c[data-o]>.antic-adv-s{visibility:visible;transition-delay:0s}
.antic-adv-d{position:absolute;inset:0;display:grid;place-items:center;border-radius:inherit;color:#fff4dc;font-weight:700;font-size:15px;transform-origin:0 50%;transform:${SHUT};transition:transform .55s cubic-bezier(.3,1.35,.5,1),filter .55s;box-shadow:inset 0 0 0 1px rgba(255,255,255,.2),0 1px 2px rgba(0,0,0,.4);outline:1px dashed rgba(255,255,255,.4);outline-offset:-5px}
.antic-adv-c[data-o]>.antic-adv-d{transform:${turn(-80)};filter:brightness(.6)}
.antic-adv-c[data-l]>.antic-adv-d{filter:saturate(.5) brightness(.78)}
.antic-adv-c[data-t]>.antic-adv-d{box-shadow:0 0 0 2px var(--antic-adv-g),0 0 14px var(--antic-adv-g)}
@media (prefers-reduced-motion:reduce){.antic-adv-d{transition:none}}
`

/** Default decorations: a star, a tree, a bauble and a parcel. [path, colour] */
const ART = [
  ['M10 1l2.6 5.6 6 .7-4.5 4.1 1.2 6L10 14.5 4.7 17.4l1.2-6L1.4 7.3l6-.7z', '#f5d36b'],
  ['M10 1l5 7h-3l4 6H4l4-6H5zM9 14h2v4H9z', '#4fbf7a'],
  ['M10 6a6 6 0 1 0 .01 0zM8.5 3h3v3h-3z', '#6fb1ff'],
  ['M3 9h6v8H3zM11 9h6v8h-6zM2 5h7v3H2zM11 5h7v3h-7zM6 1l4 4 4-4-1 4H7z', '#ef6b7b'],
]

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)

/**
 * A grid of numbered cardboard doors. Today's and earlier doors swing open on
 * a paper hinge to show whatever you put behind them; later doors only rattle.
 */
export function AdventDoorGrid({
  day,
  days = 24,
  columns = 6,
  renderDoor,
  defaultOpen,
  onOpen,
  onLocked,
  colors = ['#b23a48', '#2f6f4f', '#c08a2b'],
  glow = '#f5d36b',
  shuffle = true,
  className,
  style,
  ...schedule
}: AdventDoorGridProps) {
  const enabled = useEnabled(schedule)
  const now = new Date(useToday())
  const [open, setOpen] = useState<Record<number, boolean>>(() => {
    const o: Record<number, boolean> = {}
    for (const n of defaultOpen ?? []) o[n] = true
    return o
  })
  const rattling = useRef<Animation | null>(null)
  if (!enabled) return null

  const count = clamp(Math.round(days), 1, 31)
  const upTo = day ?? (now.getMonth() === 11 ? now.getDate() : 0)
  const today = Math.min(upTo, count)
  // a step that shares no factor with the count visits every number exactly once
  let step = shuffle && count > 7 ? 7 : 1
  while (gcd(step, count) > 1) step++

  const cells = []
  for (let i = 0; i < count; i++) {
    const n = ((i * step + (step > 1 ? 4 : 0)) % count) + 1
    const locked = n > upTo
    const isOpen = !locked && !!open[n]
    const art = ART[n % ART.length]
    cells.push(
      <button
        key={n}
        type="button"
        className="antic-adv-c"
        data-o={isOpen ? '' : undefined}
        data-l={locked ? '' : undefined}
        data-t={n === today && !isOpen ? '' : undefined}
        aria-pressed={isOpen}
        aria-disabled={locked}
        aria-label={`Door ${n}${locked ? ', locked' : ''}`}
        onClick={(e) => {
          if (!locked) {
            setOpen((o) => ({ ...o, [n]: !o[n] }))
            if (!isOpen) onOpen?.(n)
            return
          }
          onLocked?.(n)
          const door = e.currentTarget.lastElementChild
          if (!door || prefersReducedMotion() || !door.animate) return
          rattling.current?.cancel()
          rattling.current = door.animate(
            { transform: [SHUT, turn(-11), turn(1), turn(-7), turn(0.5), turn(-3), SHUT] },
            { duration: 460, easing: 'ease-out' },
          )
        }}
      >
        <span className="antic-adv-s" aria-hidden={!isOpen}>
          {renderDoor ? (
            renderDoor(n)
          ) : (
            <svg viewBox="0 0 20 20" width="58%" height="58%" aria-hidden="true">
              <path d={art[0]} fill={art[1]} />
            </svg>
          )}
        </span>
        <span className="antic-adv-d" style={{ background: colors[i % colors.length] }}>
          {n}
        </span>
      </button>,
    )
  }

  return (
    <div
      className={className ? `antic-adv ${className}` : 'antic-adv'}
      data-antic=""
      style={{ gridTemplateColumns: `repeat(${columns},1fr)`, ['--antic-adv-g' as string]: glow, ...style }}
    >
      <style>{CSS}</style>
      {cells}
    </div>
  )
}
