import { useEffect, useRef, useState, type CSSProperties, type FocusEvent, type ReactNode } from 'react'
import { useEnabled, useReducedMotion, type AnticProps } from '../../core'

export interface ColourWordFloodProps extends AnticProps {
  /** The area that gets repainted. Its accent colour must come from a CSS variable. */
  children: ReactNode
  /** Paint with `paint` without typing anything (for a demo button). `false` washes it back. */
  open?: boolean
  /** The area was painted (a colour word was typed) or washed back (reset word, Escape, the chip). */
  onOpenChange?: (open: boolean) => void
  /** Colour used when `open` switches it on. Default `'teal'`. */
  paint?: string
  /** Colour words to listen for, typed anywhere outside a text field. Any CSS colour names. */
  colors?: readonly string[]
  /** Word that washes the original colour back. Default `'reset'`. */
  resetWord?: string
  /** CSS variable holding the accent colour. Default `'--accent'`. */
  variable?: string
  /** CSS variable for text on top of the accent; set to black or white to stay readable. Default `'--accent-fg'`. */
  fgVariable?: string
  /** Show the small chip that names the colour and resets it. Default true. */
  chip?: boolean
  /** Corner radius of the wrapped element in px, so the wave is clipped to it. Default 12. */
  radius?: number
  className?: string
  style?: CSSProperties
}

interface Wave {
  id: number
  x: number
  y: number
  r: number
  c: string
}

const COLORS = 'red orange gold yellow lime green teal cyan aqua blue navy indigo violet purple magenta pink coral salmon tomato crimson orchid plum turquoise'.split(' ')
const MOVE = 'translate(-50%,-50%) scale('
const CSS =
  `@keyframes antic-flood{0%{transform:${MOVE}0);opacity:.75}55%{transform:${MOVE}1);opacity:.6}to{transform:${MOVE}1);opacity:0}}` +
  '@keyframes antic-flood-fade{0%,to{opacity:0}40%{opacity:.45}}'

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))

/** Black or white, whichever reads better on top of `color`. */
function inkOn(color: string, el: HTMLElement) {
  const probe = document.createElement('i')
  probe.style.color = color
  el.appendChild(probe)
  const [r = 0, g = 0, b = 0] = (getComputedStyle(probe).color.match(/[\d.]+/g) || []).map(Number)
  probe.remove()
  return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? '#111' : '#fff'
}

/**
 * Type a colour name and a wave of paint spreads from the cursor, recolouring
 * the wrapped area's accent variable. Type another colour to repaint; type
 * "reset" or press Escape and the original colour washes back.
 */
export function ColourWordFlood({
  children,
  open,
  onOpenChange,
  paint = 'teal',
  colors = COLORS,
  resetWord = 'reset',
  variable = '--accent',
  fgVariable = '--accent-fg',
  chip = true,
  radius = 12,
  className,
  style,
  ...schedule
}: ColourWordFloodProps) {
  const enabled = useEnabled(schedule)
  const reduced = useReducedMotion()
  const [ink, setInk] = useState<string | null>(null)
  const [wave, setWave] = useState<Wave | null>(null)
  const host = useRef<HTMLDivElement | null>(null)
  const pointer = useRef<[number, number] | null>(null) // last pointer position, client px
  const before = useRef<EventTarget | null>(null) // what had focus before the chip took it
  const memo = useRef<{ saved: string[] | null; base: string; n: number }>({ saved: null, base: '', n: 0 })
  const change = useRef(onOpenChange)
  change.current = onOpenChange
  const shown = enabled ? ink : null

  const dip = (next: string | null) => {
    if (next === ink) return
    // The chip is about to disappear: hand focus back first.
    if (!next && host.current?.querySelector('[data-flood-chip]') === document.activeElement) (before.current as HTMLElement | null)?.focus?.()
    setInk(next)
    if (!next !== !ink) change.current?.(!!next)
  }

  useEffect(() => {
    // a colour that was typed stays; `paint` is only for switching on from clean
    if (open !== undefined) setInk((cur) => (open ? (cur ?? paint) : null))
  }, [open, paint])

  // Remember where the cursor is, so the paint starts there.
  useEffect(() => {
    const el = host.current
    if (!el || !enabled) return
    const onMove = (e: PointerEvent) => {
      pointer.current = [e.clientX, e.clientY]
    }
    el.addEventListener('pointermove', onMove, { passive: true })
    el.addEventListener('pointerdown', onMove, { passive: true })
    return () => {
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerdown', onMove)
    }
  }, [enabled])

  const latest = useRef({ colors, resetWord, ink, dip })
  latest.current = { colors, resetWord, ink, dip }

  // The secret: type a colour name anywhere outside a text field.
  useEffect(() => {
    if (!enabled) return
    let typed = ''
    const onKey = (e: KeyboardEvent) => {
      const { colors: list, resetWord: reset, ink: current, dip: apply } = latest.current
      if (e.key === 'Escape') {
        if (current) apply(null)
        return
      }
      if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return
      typed = (typed + e.key.toLowerCase()).slice(-24)
      let hit = ''
      for (const c of list) if (c.length > hit.length && typed.endsWith(c.toLowerCase())) hit = c
      if (current && typed.endsWith(reset.toLowerCase())) {
        typed = ''
        apply(null)
      } else if (hit) {
        typed = ''
        apply(hit.toLowerCase())
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled])

  // Send the wave out, and swap the colour underneath it part-way through.
  useEffect(() => {
    const el = host.current
    const m = memo.current
    if (!el || (!shown && !m.saved)) return
    if (!m.saved) {
      m.saved = [el.style.getPropertyValue(variable), el.style.getPropertyValue(fgVariable)]
      m.base = getComputedStyle(el).getPropertyValue(variable).trim() || '#888'
    }
    const color = shown ?? m.base
    const r = el.getBoundingClientRect()
    const p = pointer.current
    const inside = p && p[0] >= r.left && p[0] <= r.right && p[1] >= r.top && p[1] <= r.bottom
    const x = inside ? p[0] - r.left : r.width / 2
    const y = inside ? p[1] - r.top : r.height / 2
    setWave({ id: ++m.n, x, y, c: color, r: Math.hypot(Math.max(x, r.width - x), Math.max(y, r.height - y)) + 2 })
    let done = false
    const apply = () => {
      if (done) return
      done = true
      const st = el.style
      if (shown) {
        st.setProperty(variable, shown)
        st.setProperty(fgVariable, inkOn(shown, el))
      } else if (m.saved) {
        const saved = m.saved
        ;[variable, fgVariable].forEach((name, i) => (saved[i] ? st.setProperty(name, saved[i]) : st.removeProperty(name)))
        m.saved = null
      }
    }
    if (reduced) return apply()
    const id = setTimeout(apply, 230)
    return () => {
      clearTimeout(id)
      apply()
    }
  }, [shown])

  const keep = (e: FocusEvent) => {
    before.current = e.relatedTarget
  }

  return (
    <div ref={host} className={className} style={{ position: 'relative', ...style }} data-antic="">
      {children}
      {wave && (
        <div aria-hidden="true" style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none', borderRadius: radius, zIndex: 2 }}>
          <style>{CSS}</style>
          <div
            key={wave.id}
            onAnimationEnd={() => setWave(null)}
            style={
              reduced
                ? { position: 'absolute', inset: 0, background: wave.c, opacity: 0, animation: 'antic-flood-fade .5s ease-in-out' }
                : {
                    position: 'absolute',
                    left: wave.x,
                    top: wave.y,
                    width: wave.r * 2,
                    height: wave.r * 2,
                    borderRadius: '50%',
                    background: wave.c,
                    opacity: 0,
                    animation: 'antic-flood .75s cubic-bezier(.3,.7,.3,1)',
                  }
            }
          />
        </div>
      )}
      {chip && shown && (
        <button
          type="button"
          data-flood-chip=""
          onClick={() => dip(null)}
          onFocus={keep}
          aria-label={`Painted ${shown}. Wash the colour back.`}
          style={{
            position: 'absolute',
            right: 8,
            bottom: 8,
            zIndex: 3,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            font: '600 11px/1 ui-sans-serif,system-ui,sans-serif',
            padding: '4px 8px 4px 5px',
            color: '#fff',
            background: 'rgba(0,0,0,.6)',
            border: '1px solid rgba(255,255,255,.28)',
            borderRadius: 999,
            cursor: 'pointer',
          }}
        >
          <span style={{ width: 10, height: 10, borderRadius: '50%', background: shown, border: '1px solid rgba(255,255,255,.5)' }} />
          {shown}
          <span aria-hidden="true">×</span>
        </button>
      )}
    </div>
  )
}
