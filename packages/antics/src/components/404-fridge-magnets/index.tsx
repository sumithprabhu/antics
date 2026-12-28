import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { clamp, rand, useEnabled, type AnticProps } from '../../core'
import { splitGraphemes } from '../../core/graphemes'

export interface FridgeMagnets404Props extends AnticProps {
  /** The not-found message. Every letter becomes a magnet. Default "404 page not found". */
  message?: string
  /** Extra loose letters to spell new things with. Default "lost?". */
  spares?: string
  /** Where the home magnet goes. It is a real link. Default "/". */
  href?: string
  /** Text of the home magnet. Default "Take me home". */
  homeLabel?: ReactNode
  /** Text of the button that puts every magnet back. Default "Tidy up". */
  tidyLabel?: string
  /** Magnet colours, used in turn. */
  colors?: string[]
  /** Letter size in px. Default 26. */
  size?: number
  /** Extra actions (search, report a broken link). Shown under the magnets, never draggable. */
  children?: ReactNode
  className?: string
  style?: CSSProperties
}

const CSS =
  '.antic-fm{position:relative;display:flex;flex-direction:column;align-items:center;gap:.6em;line-height:1}' +
  '.antic-fm-r{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:.5em .75em}' +
  '.antic-fm-w{display:flex;gap:.16em}' +
  '.antic-fm-m{position:relative;display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;min-width:1.45em;height:1.7em;margin:0;padding:0 .3em;border:0;border-radius:.26em;font:800 1em/1 ui-rounded,system-ui,sans-serif;color:#171a21;background:var(--c);box-shadow:inset 0 -.13em 0 rgba(0,0,0,.2),inset 0 .07em 0 rgba(255,255,255,.4),0 .08em .14em rgba(0,0,0,.45);cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none;text-decoration:none;translate:var(--x,0) var(--y,0);rotate:var(--r,0deg);transition:translate .45s cubic-bezier(.3,1.3,.5,1),rotate .25s,scale .2s cubic-bezier(.34,1.56,.64,1),box-shadow .2s;animation:antic-fm-in .45s cubic-bezier(.3,1.3,.5,1) backwards}' +
  '.antic-fm-m:focus-visible{outline:2px solid var(--c);outline-offset:3px}' +
  '.antic-fm-m.lift{scale:1.14;cursor:grabbing;transition:rotate .2s,scale .15s,box-shadow .2s;box-shadow:inset 0 -.13em 0 rgba(0,0,0,.2),inset 0 .07em 0 rgba(255,255,255,.4),0 .5em .7em rgba(0,0,0,.4)}' +
  // the way out and the tidy button always stay on top of the letters
  '.antic-fm-h,.antic-fm-t,.antic-fm-c{z-index:99999!important}' +
  '.antic-fm-t,.antic-fm-c{position:relative}' +
  '.antic-fm-h{--c:#f3efe4;height:2.5em;padding:0 1.1em;border-radius:9em;font-size:.6em;font-weight:700}' +
  '.antic-fm-t{font:600 .5em/1 system-ui,sans-serif;color:inherit;background:none;border:1px solid;border-radius:9em;padding:.65em 1.1em;opacity:.6;cursor:pointer}' +
  '.antic-fm-t:hover,.antic-fm-t:focus-visible{opacity:1}' +
  '.antic-fm-s{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}' +
  '@keyframes antic-fm-in{from{opacity:0;translate:0 -1.1em}}' +
  '@media (prefers-reduced-motion:reduce){.antic-fm-m{transition:none!important;animation:none}}'

const STEPS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}
const DEFAULT_COLORS = ['#ff6b6b', '#ffd166', '#5ad4a6', '#5cc8f5', '#b9a1ff', '#ff9f5a']

/** The tilt a magnet has when it is tidy. Fixed per index so server and client agree. */
const tilt = (n: number, loose: boolean) => (((n * 7) % 9) - 4) * (loose ? 2.6 : 0.9)

/**
 * The not-found message as fridge magnets. Drag any letter anywhere on the
 * board, spell something better, then tidy up. The home link is a magnet too:
 * drag it around or click it to leave.
 */
export function FridgeMagnets404({
  message = '404 page not found',
  spares = 'lost?',
  href = '/',
  homeLabel = 'Take me home',
  tidyLabel = 'Tidy up',
  colors = DEFAULT_COLORS,
  size = 26,
  children,
  className,
  style,
  ...schedule
}: FridgeMagnets404Props) {
  const enabled = useEnabled(schedule)
  const board = useRef<HTMLDivElement | null>(null)
  const s = useRef({
    pos: [] as number[], // x, y offset from the tidy spot, per magnet
    el: null as HTMLElement | null,
    id: -1,
    ox: 0,
    oy: 0,
    moved: false,
    z: 1,
  }).current

  const words = message.toUpperCase().split(/\s+/).filter(Boolean).map(splitGraphemes)
  const loose = splitGraphemes(spares.toUpperCase()).filter((ch) => ch.trim())
  const firstLoose = words.reduce((total, word) => total + word.length, 0)

  /** Put magnet `el` at an offset, kept inside the board. */
  const place = (el: HTMLElement, x: number, y: number) => {
    const b = board.current
    if (!b) return
    const i = +el.dataset.m! * 2
    s.pos[i] = x = clamp(x, 4 - el.offsetLeft, b.clientWidth - el.offsetLeft - el.offsetWidth - 4)
    s.pos[i + 1] = y = clamp(y, 4 - el.offsetTop, b.clientHeight - el.offsetTop - el.offsetHeight - 4)
    el.style.transitionDelay = ''
    el.style.setProperty('--x', `${x}px`)
    el.style.setProperty('--y', `${y}px`)
  }
  // A narrower board rewraps the letters: bring any that would now hang over the edge back inside.
  useEffect(() => {
    const b = board.current
    if (!b) return
    const ro = new ResizeObserver(() =>
      b.querySelectorAll<HTMLElement>('[data-m]').forEach((el) => {
        const i = +el.dataset.m! * 2
        if (s.pos[i] || s.pos[i + 1]) place(el, s.pos[i], s.pos[i + 1])
      }),
    )
    ro.observe(b)
    return () => ro.disconnect()
  }, [])
  const magnet = (target: EventTarget) => (enabled ? (target as HTMLElement).closest<HTMLElement>('[data-m]') : null)

  const down = (e: PointerEvent) => {
    const el = magnet(e.target)
    if (!el || e.button || s.el) return // one magnet per hand
    const i = +el.dataset.m! * 2
    s.el = el
    s.id = e.pointerId
    s.ox = e.clientX - (s.pos[i] || 0)
    s.oy = e.clientY - (s.pos[i + 1] || 0)
    s.moved = false
    el.setPointerCapture(e.pointerId)
  }
  const move = (e: PointerEvent) => {
    const el = s.el
    if (!el || e.pointerId !== s.id) return
    const i = +el.dataset.m! * 2
    const x = e.clientX - s.ox
    const y = e.clientY - s.oy
    if (!s.moved) {
      // A few px of slack so a plain click on the home magnet still navigates.
      if (Math.hypot(x - (s.pos[i] || 0), y - (s.pos[i + 1] || 0)) < 4) return
      s.moved = true
      el.classList.add('lift')
      el.style.zIndex = `${++s.z}`
      el.style.setProperty('--r', `${rand(-7, 7)}deg`)
    }
    place(el, x, y)
  }
  const drop = (e: PointerEvent) => {
    if (e.pointerId !== s.id) return
    const el = s.el
    s.el = null
    if (!el || !s.moved) return
    el.classList.remove('lift')
    el.style.setProperty('--r', `${rand(-9, 9)}deg`)
    // The click that ends a drag arrives right after this; let it see `moved` first.
    setTimeout(() => (s.moved = false))
  }
  const click = (e: MouseEvent) => {
    if (s.moved) {
      e.preventDefault() // a drag is not a click: do not follow the link
      return
    }
    const el = magnet(e.target)
    if (!el || e.detail || el.tagName !== 'BUTTON') return
    // Space or Enter on a letter hands focus to the next one (Shift: the previous).
    const all = board.current!.querySelectorAll<HTMLElement>('button[data-m]')
    all[(+el.dataset.m! + (e.shiftKey ? all.length - 1 : 1)) % all.length].focus()
  }
  const key = (e: KeyboardEvent) => {
    const el = magnet(e.target)
    const step = STEPS[e.key]
    if (!el || !step) return
    e.preventDefault()
    const i = +el.dataset.m! * 2
    const by = e.shiftKey ? 40 : 12
    place(el, (s.pos[i] || 0) + step[0] * by, (s.pos[i + 1] || 0) + step[1] * by)
  }
  /** One tab stop for all letters: the last focused letter is the one Tab returns to. */
  const focus = (e: { target: EventTarget }) => {
    const el = e.target as HTMLElement
    if (!el.matches('button[data-m]')) return
    board.current?.querySelector('button[data-m][tabindex="0"]')?.setAttribute('tabindex', '-1')
    el.tabIndex = 0
  }
  const tidy = () => {
    board.current?.querySelectorAll<HTMLElement>('[data-m]').forEach((el, n) => {
      s.pos[n * 2] = s.pos[n * 2 + 1] = 0
      el.style.transitionDelay = `${n * 16}ms`
      el.style.setProperty('--x', '0px')
      el.style.setProperty('--y', '0px')
      el.style.setProperty('--r', `${n < count - 1 ? tilt(n, n >= firstLoose) : 0}deg`)
    })
  }

  let count = 0
  const letter = (ch: string) => {
    const n = count++
    return (
      <button
        key={n}
        type="button"
        className="antic-fm-m"
        data-m={n}
        tabIndex={n ? -1 : 0}
        aria-label={`Magnet ${ch}. Arrow keys move it, Space picks the next one.`}
        style={
          {
            '--c': colors[n % colors.length],
            '--r': `${tilt(n, n >= firstLoose)}deg`,
            animationDelay: `${n * 22}ms`,
          } as CSSProperties
        }
      >
        {ch}
      </button>
    )
  }

  return (
    <div
      ref={board}
      className={className ? `antic-fm ${className}` : 'antic-fm'}
      style={{ fontSize: size, ...style }}
      data-antic=""
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={drop}
      onPointerCancel={drop}
      onClickCapture={click}
      onKeyDown={key}
      onFocus={focus}
    >
      <style>{CSS}</style>
      <div className="antic-fm-r" dir="auto">
        <span className="antic-fm-s">{message}</span>
        {words.map((word, w) => (
          <span key={w} className="antic-fm-w" dir="auto">
            {word.map(letter)}
          </span>
        ))}
      </div>
      {loose.length > 0 && <div className="antic-fm-r">{loose.map(letter)}</div>}
      <div className="antic-fm-r">
        <a className="antic-fm-m antic-fm-h" href={href} data-m={count++} draggable={false} style={{ animationDelay: `${count * 22}ms` }}>
          {homeLabel}
        </a>
        {enabled && (
          <button type="button" className="antic-fm-t" onClick={tidy}>
            {tidyLabel}
          </button>
        )}
      </div>
      {children && <div className="antic-fm-c" style={{ fontSize: '.55em' }}>{children}</div>}
    </div>
  )
}
