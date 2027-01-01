import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { clamp, useEnabled, useReducedMotion, type AnticProps } from '../../core'

export interface ReceiptPrinterRollProps extends AnticProps {
  /** The pay button (or any element) the receipt prints out of. */
  children: ReactNode
  /** Prints one receipt each time this value changes (not on mount). */
  trigger?: number | string
  /** Line items as `[label, amount]` pairs. */
  lines?: [string, string][]
  /** The total, already formatted. Omit to leave the total row out. */
  total?: string
  /** Heading at the top of the receipt. Default `'THANK YOU'`. */
  title?: string
  /** How the paper feeds: one smooth quiet feed, line-by-line steps, or steps and a sway at the end. Default `'low'`. */
  intensity?: 'low' | 'medium' | 'high'
  /** Paper width in px. Default 148. */
  width?: number
  /** Paper colour. */
  paper?: string
  /** Print colour. */
  ink?: string
  /** Leave a sliver of paper showing under the element while idle. Default `true`. */
  lip?: boolean
  /** Drop the receipt by itself after this many ms. `0` keeps it until it is torn off. Default 0. */
  dismissAfter?: number
  /** Called when the receipt is torn off. */
  onTear?: () => void
  className?: string
  style?: CSSProperties
}

const SWAY = { low: 0, medium: 1.5, high: 3.5 }
/** Saw-tooth bottom edge. */
const ZIG = 'conic-gradient(from -45deg at bottom,#0000,#000 1deg 89deg,#0000 90deg) 50%/8px 100%'
const row: CSSProperties = { display: 'flex', justifyContent: 'space-between', gap: 8 }
const NONE: [string, string][] = []

/**
 * A narrow paper receipt prints out of the pay button and hangs there.
 * Drag it (or focus it and press Enter) to tear it off along the perforation.
 */
export function ReceiptPrinterRoll({
  children,
  trigger,
  lines = NONE,
  total,
  title = 'THANK YOU',
  intensity = 'low',
  width = 148,
  paper = '#f4efe4',
  ink = '#2a2c33',
  lip = true,
  dismissAfter = 0,
  onTear,
  className,
  style,
  ...schedule
}: ReceiptPrinterRollProps) {
  const enabled = useEnabled(schedule)
  const reduced = useReducedMotion()
  const seen = useRef(trigger)
  const sheet = useRef<HTMLDivElement | null>(null)
  const onTearRef = useRef(onTear)
  onTearRef.current = onTear
  const body = useRef<HTMLDivElement | null>(null)
  const host = useRef<HTMLDivElement | null>(null)
  const drag = useRef<{ x: number; y: number; a: number } | null>(null)
  const sway = useRef<Animation | null>(null)
  /** phase: 0 idle, 1 printing, 2 hanging, 3 torn off and falling. `run` gives every receipt fresh elements. */
  const [st, setSt] = useState({ phase: 0, run: 0 })
  const { phase, run } = st

  /** A new receipt pushes the old one out: a copy of it falls away while the new one prints. */
  const drop = () => {
    const el = body.current
    const box = host.current
    if (phase < 2 || reduced || !el || !box) return
    const now = getComputedStyle(el)
    const copy = el.cloneNode(true) as HTMLElement
    for (const name of ['role', 'tabindex', 'aria-label']) copy.removeAttribute(name)
    copy.setAttribute('aria-hidden', 'true')
    Object.assign(copy.style, { position: 'absolute', top: '100%', left: '50%', width: `${width}px`, marginLeft: `${-width / 2}px`, zIndex: 1, pointerEvents: 'none' })
    box.append(copy)
    copy.animate([{ transform: now.transform, opacity: now.opacity }, { transform: 'translate(36px,170px) rotate(-22deg)', opacity: 0 }], {
      duration: 560,
      easing: 'cubic-bezier(.45,0,.9,.6)',
      fill: 'forwards',
    }).onfinish = () => copy.remove()
  }

  useEffect(() => {
    const fresh = seen.current !== trigger
    seen.current = trigger
    if (!enabled) setSt((s) => (s.phase ? { ...s, phase: 0 } : s))
    else if (fresh) {
      drop()
      setSt((s) => ({ phase: reduced ? 2 : 1, run: s.run + 1 }))
    }
  }, [trigger, enabled])

  // feed the paper out of the slot
  useEffect(() => {
    const el = sheet.current
    if (phase !== 1 || !el) return
    const rows = lines.length + 6
    const a = el.animate([{ transform: 'translateY(-100%)' }, { transform: 'none' }], {
      duration: 500 + rows * 70,
      easing: intensity === 'low' ? 'cubic-bezier(.3,.6,.4,1)' : `steps(${rows})`,
      fill: 'forwards',
    })
    a.onfinish = () => setSt((s) => (s.phase === 1 ? { ...s, phase: 2 } : s))
    return () => a.cancel()
  }, [phase, run])

  const tear = (dir: number) => {
    const el = body.current
    if (phase !== 2 || !el) return
    onTearRef.current?.()
    // The paper is about to go: keep keyboard focus here instead of losing it to the page.
    // Not on the button itself, or a held Enter would press it and pay again.
    if (el === document.activeElement) host.current?.focus({ preventScroll: true })
    if (reduced) return setSt((s) => ({ ...s, phase: 0 }))
    setSt((s) => ({ ...s, phase: 3 }))
    el.style.transition = 'none'
    const a = el.animate(
      [{ transform: getComputedStyle(el).transform }, { transform: `translate(${dir * 36}px,150px) rotate(${dir * -22}deg)`, opacity: 0 }],
      { duration: 560, easing: 'cubic-bezier(.45,0,.9,.6)', fill: 'forwards' },
    )
    a.onfinish = () => setSt((s) => (s.phase === 3 && s.run === run ? { ...s, phase: 0 } : s))
  }

  // once it hangs: a small sway, and the optional timer
  useEffect(() => {
    if (phase !== 2) return
    const a = SWAY[intensity]
    if (a && !reduced)
      sway.current = body.current?.animate(
        [{ transform: 'none' }, { transform: `rotate(${a}deg)` }, { transform: `rotate(${-a / 2}deg)` }, { transform: 'none' }],
        { duration: 900, easing: 'ease-in-out' },
      ) ?? null
    if (!dismissAfter) return
    const timer = setTimeout(() => tear(1), dismissAfter)
    return () => clearTimeout(timer)
  }, [phase, run])

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (phase !== 2 || e.button) return
    e.currentTarget.setPointerCapture(e.pointerId)
    // take the paper as it hangs, even mid-sway or on its way back from the last pull
    const { transform } = getComputedStyle(e.currentTarget)
    const m = new DOMMatrixReadOnly(transform)
    sway.current?.cancel()
    e.currentTarget.style.transition = 'none'
    e.currentTarget.style.transform = transform
    drag.current = { x: e.clientX, y: e.clientY, a: (Math.atan2(m.b, m.a) * 180) / Math.PI }
  }
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x
    const dy = Math.max(0, e.clientY - d.y)
    // the paper swings from the perforation as it is pulled, then gives
    e.currentTarget.style.transform = `rotate(${clamp(d.a - dx * 0.14, -14, 14)}deg) translateY(${Math.min(dy, 60) * 0.2}px)`
    if (Math.hypot(dx, dy) > 46) {
      drag.current = null
      tear(dx < 0 ? -1 : 1)
    }
  }
  const up = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return
    drag.current = null
    e.currentTarget.style.transition = reduced ? 'none' : 'transform .4s cubic-bezier(.3,1.5,.5,1)'
    e.currentTarget.style.transform = ''
  }
  const key = (e: KeyboardEvent) => {
    if (!['Enter', ' ', 'Escape', 'Delete', 'Backspace'].includes(e.key)) return
    e.preventDefault()
    tear(1)
  }

  const face = `linear-gradient(90deg,#0002,#0000 10%,#0000 90%,#0002),${paper}`
  const rule = <div style={{ borderTop: `1px dashed ${ink}`, opacity: 0.4, margin: '5px 0' }} />

  return (
    <div ref={host} tabIndex={-1} className={className} data-antic="" style={{ position: 'relative', display: 'inline-block', outline: 'none', ...style }}>
      {children}
      <div
        style={{
          position: 'absolute',
          top: '100%',
          left: '50%',
          width,
          marginLeft: -width / 2,
          marginTop: -1,
          zIndex: 2,
          overflow: phase === 1 ? 'hidden' : 'visible',
          pointerEvents: 'none',
        }}
      >
        {enabled && lip && (phase === 0 || phase === 3) && (
          <div aria-hidden="true" style={{ position: 'absolute', inset: '0 0 auto', height: 7, background: face, maskImage: ZIG, WebkitMaskImage: ZIG }} />
        )}
        {phase > 0 && (
          <div key={run} ref={sheet} style={{ transform: phase === 1 ? 'translateY(-100%)' : undefined }}>
            <div
              ref={body}
              role="button"
              tabIndex={phase === 2 ? 0 : -1}
              aria-label="Receipt. Press Enter to tear it off."
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={up}
              onKeyDown={key}
              style={{
                transformOrigin: '50% 0',
                filter: 'drop-shadow(0 3px 5px #0005)',
                pointerEvents: phase === 2 ? 'auto' : 'none',
                touchAction: 'none',
                cursor: 'grab',
                userSelect: 'none',
                WebkitUserSelect: 'none',
              }}
            >
              <div
                style={{
                  background: face,
                  color: ink,
                  font: '10px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace',
                  textAlign: 'left',
                  whiteSpace: 'nowrap',
                  padding: '0 10px 14px',
                  maskImage: ZIG,
                  WebkitMaskImage: ZIG,
                }}
              >
                {/* the perforation it tears along */}
                <div style={{ borderBottom: `1px dashed ${ink}`, opacity: 0.3, height: 6, margin: '0 -10px 6px' }} />
                <div style={{ textAlign: 'center', fontWeight: 700, letterSpacing: '.12em' }}>{title}</div>
                {rule}
                {lines.map(([label, amount], i) => (
                  <div key={i} style={row}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>
                    <span>{amount}</span>
                  </div>
                ))}
                {total != null && (
                  <>
                    {rule}
                    <div style={{ ...row, fontWeight: 700 }}>
                      <span>TOTAL</span>
                      <span>{total}</span>
                    </div>
                  </>
                )}
                <div
                  aria-hidden="true"
                  style={{
                    height: 14,
                    marginTop: 8,
                    opacity: 0.8,
                    background: `repeating-linear-gradient(90deg,${ink} 0 1px,#0000 1px 3px,${ink} 3px 5px,#0000 5px 6px,${ink} 6px 7px,#0000 7px 11px)`,
                  }}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
