import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { prefersReducedMotion, useEnabled, type AnticProps } from '../../core'

export interface OfflineMorseKeyProps extends AnticProps {
  /** The offline message. It sits next to the key and is never covered. */
  children?: ReactNode
  /** Connection state. Leave undefined to follow the browser's online/offline events. */
  online?: boolean
  /** Runs a connection check. Called on a key press, at most once per `checkEvery` ms. */
  onCheck?: () => void
  /** Minimum gap between two `onCheck` calls, in ms. Default 2000. */
  checkEvery?: number
  /** Text of the key, which is the real retry button. Default "Retry". */
  label?: ReactNode
  /** Small hint printed at the start of the tape. */
  hint?: string
  /** Tape colour. Default a warm paper. */
  paper?: string
  /** Colour of the dots, dashes and letters. Default a dark ink. */
  ink?: string
  /** Key colour. Default brass. */
  accent?: string
  className?: string
  style?: CSSProperties
}

interface Mark {
  k: number
  /** Dots and dashes. */
  m: string
  /** The decoded letter, empty while the letter is still being keyed. */
  c: string
}

const CODES = '.- -... -.-. -.. . ..-. --. .... .. .--- -.- .-.. -- -. --- .--. --.- .-. ... - ..- ...- .-- -..- -.-- --..'.split(' ')
const MAX = 18
const LONG = 220 // a press longer than this is a dash, ms
const GAP = 700 // silence that ends a letter, ms
const STAR = '★'

const word = (text: string, k: number): Mark[] => [...text].map((c, i) => ({ k: k + i, m: CODES[c.charCodeAt(0) - 65], c }))

const CSS =
  '.antic-mk{display:flex;flex-direction:column;gap:.7em}' +
  '.antic-mk-t{display:flex;justify-content:flex-end;align-items:center;gap:.75em;height:3.3em;padding:0 .8em;overflow:hidden;box-sizing:border-box;border-radius:.3em;border-right:.35em solid var(--a);background:var(--p);color:var(--i);font:600 .8em/1 ui-monospace,SFMono-Regular,Menlo,monospace;box-shadow:inset 0 -.15em 0 rgba(0,0,0,.12);transition:height .45s cubic-bezier(.3,.7,.2,1),opacity .4s,margin .45s}' +
  '.antic-mk-t.up{height:0;opacity:0;margin-bottom:-.875em}' +
  '.antic-mk-h{flex:none;margin-right:auto;opacity:.55;font-weight:500;white-space:nowrap}' +
  '.antic-mk-l{flex:none;display:flex;flex-direction:column;align-items:center;gap:.5em;max-width:8em;overflow:hidden;animation:antic-mk-in .25s ease-out backwards}' +
  '.antic-mk-s{display:flex;align-items:center;gap:.24em;height:.42em}' +
  '.antic-mk-s i{flex:none;width:.42em;height:.42em;border-radius:.42em;background:currentColor}' +
  '.antic-mk-s .d{width:1.15em}' +
  '.antic-mk-s .v{opacity:.55;animation:antic-mk-g .01s .22s forwards}' +
  '.antic-mk-l b{height:1em;font-weight:800}' +
  '.antic-mk-w b{animation:antic-mk-w .7s cubic-bezier(.3,1.5,.5,1)}' +
  '.antic-mk-b{display:flex;align-items:center;gap:1em}' +
  '.antic-mk-k{flex:none;margin:0 0 .25em;padding:.6em 1.3em;border:0;border-radius:9em;font:inherit;font-weight:700;color:var(--i);background:var(--a);cursor:pointer;touch-action:manipulation;user-select:none;-webkit-user-select:none;box-shadow:0 .25em 0 rgba(0,0,0,.4),inset 0 .1em 0 rgba(255,255,255,.4);transition:translate .06s,box-shadow .06s}' +
  '.antic-mk-k:focus-visible{outline:2px solid var(--a);outline-offset:3px}' +
  '.antic-mk-k.on{translate:0 .2em;box-shadow:0 .05em 0 rgba(0,0,0,.4),inset 0 .1em 0 rgba(255,255,255,.4)}' +
  '.antic-mk-r{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}' +
  '@keyframes antic-mk-in{from{max-width:0;opacity:0}}' +
  '@keyframes antic-mk-g{to{width:1.15em}}' +
  '@keyframes antic-mk-w{from{scale:0;rotate:-180deg}}' +
  '@media (prefers-reduced-motion:reduce){.antic-mk-l,.antic-mk-w b{animation:none!important}.antic-mk-t,.antic-mk-k{transition:none}}'

/**
 * The Retry button of an offline notice works like a telegraph key. A short
 * press prints a dot on the paper tape above it, a long press prints a dash,
 * and a pause turns them into a letter. Every press also asks for a
 * (rate-limited) connection check. When the network is back the tape prints
 * CONNECTED and rolls up.
 */
export function OfflineMorseKey({
  children,
  online,
  onCheck,
  checkEvery = 2000,
  label = 'Retry',
  hint = 'tap ·  hold –',
  paper = '#f1e8d4',
  ink = '#2b2620',
  accent = '#e0b25a',
  className,
  style,
  ...schedule
}: OfflineMorseKeyProps) {
  const enabled = useEnabled(schedule)
  const [net, setNet] = useState(true)
  const up = online ?? net
  const [rolled, setRolled] = useState(up)
  const [held, setHeld] = useState(false)
  const [conn, setConn] = useState(false)
  const [tape, setTape] = useState(() => word('HI', 0))
  const s = useRef({ tape, id: 1, t0: 0, timer: 0, checked: 0, was: false, conn: false }).current
  const freshWord = (text: string) => [...text].map((c) => ({ k: ++s.id, m: CODES[c.charCodeAt(0) - 65], c }))

  const put = (next: Mark[]) => setTape((s.tape = next.slice(-MAX)))

  /** A pause ends the letter: decode it, and reward an SOS. */
  const close = () => {
    const last = s.tape[s.tape.length - 1]
    if (!last || last.c) return
    const rest = s.tape.slice(0, -1)
    if (last.m) {
      const i = CODES.indexOf(last.m)
      rest.push({ ...last, c: i < 0 ? '?' : String.fromCharCode(65 + i) })
      if (rest.slice(-3).map((x) => x.c).join('') === 'SOS') rest.push({ k: ++s.id, m: '', c: STAR })
    }
    put(rest)
  }

  /** `at` is when the press really happened, so a busy page cannot turn a dot into a dash. */
  const press = (on: boolean, at: number, cancel?: boolean) => {
    const typing = enabled && !up
    const last = s.tape[s.tape.length - 1]
    if (on) {
      if (s.t0) return
      s.t0 = at || 1
      setHeld(true)
      clearTimeout(s.timer)
      if (typing && (!last || last.c)) put([...s.tape, { k: ++s.id, m: '', c: '' }])
      return
    }
    if (!s.t0) return
    const long = at - s.t0 > LONG
    s.t0 = 0
    setHeld(false)
    if (typing && last && !last.c) {
      const m = cancel ? last.m : last.m + (long ? '-' : '.')
      put([...s.tape.slice(0, -1), { ...last, m }])
      s.timer = window.setTimeout(close, m.length > 4 ? 0 : GAP)
    }
    if (cancel) return
    const now = Date.now()
    if (now - s.checked >= checkEvery) {
      s.checked = now
      onCheck?.()
    }
  }
  const key = (e: KeyboardEvent, on: boolean) => {
    if (e.key !== ' ' && e.key !== 'Enter') return
    e.preventDefault()
    if (!(on && e.repeat)) press(on, e.timeStamp)
  }

  // Follow the browser unless the app tells us the connection state itself.
  useEffect(() => {
    const sync = () => setNet(navigator.onLine)
    sync()
    window.addEventListener('online', sync)
    window.addEventListener('offline', sync)
    return () => {
      window.removeEventListener('online', sync)
      window.removeEventListener('offline', sync)
      clearTimeout(s.timer)
    }
  }, [])

  useEffect(() => {
    if (!up) {
      s.was = true
      setRolled(false)
      if (s.conn) {
        s.conn = false
        setConn(false)
        put(freshWord('HI'))
      }
      return
    }
    if (!s.was || !enabled) {
      setRolled(true)
      return
    }
    // Back online: print CONNECTED, let it be read, then roll the tape up.
    s.conn = true
    setConn(true)
    put(freshWord('CONNECTED'))
    const t = setTimeout(() => setRolled(true), prefersReducedMotion() ? 0 : 2600)
    return () => clearTimeout(t)
  }, [up, enabled])

  const vars = { '--p': paper, '--i': ink, '--a': accent, ...style } as CSSProperties

  return (
    <div className={className ? `antic-mk ${className}` : 'antic-mk'} style={vars} data-antic="">
      <style>{CSS}</style>
      {enabled && (
        <div className={rolled ? 'antic-mk-t up' : 'antic-mk-t'} aria-hidden="true">
          <span className="antic-mk-h">{hint}</span>
          {tape.map((it, i) => (
            <span
              key={it.k}
              className={it.c === STAR ? 'antic-mk-l antic-mk-w' : 'antic-mk-l'}
              style={conn ? { animationDelay: `${i * 90}ms` } : undefined}
            >
              <span className="antic-mk-s">
                {[...it.m].map((ch, j) => (
                  <i key={j} className={ch === '-' ? 'd' : undefined} />
                ))}
                {held && !it.c && i === tape.length - 1 && <i className="v" />}
              </span>
              <b>{it.c || ' '}</b>
            </span>
          ))}
        </div>
      )}
      <div className="antic-mk-b">
        <div style={{ flex: 1, minWidth: 0 }}>{children}</div>
        <button
          type="button"
          className={held ? 'antic-mk-k on' : 'antic-mk-k'}
          onPointerDown={(e) => {
            if (e.button) return
            e.currentTarget.setPointerCapture(e.pointerId)
            press(true, e.timeStamp)
          }}
          onPointerUp={(e) => press(false, e.timeStamp)}
          onPointerCancel={() => press(false, 0, true)}
          onBlur={() => press(false, 0, true)}
          onKeyDown={(e) => key(e, true)}
          onKeyUp={(e) => key(e, false)}
          // Screen readers and voice control click without any press: count it as one tap.
          onClick={(e) => {
            if (e.detail || s.t0) return
            press(true, e.timeStamp)
            press(false, e.timeStamp)
          }}
        >
          {label}
        </button>
      </div>
      {enabled && (
        <span className="antic-mk-r" role="status">
          {conn ? 'Connected' : tape.map((it) => it.c).join('')}
        </span>
      )}
    </div>
  )
}
