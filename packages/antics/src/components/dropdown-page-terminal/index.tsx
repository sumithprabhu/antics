import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { clamp, useEnabled, useReducedMotion, type AnticProps, inert } from '../../core'

export interface DropdownPageTerminalProps extends AnticProps {
  /** The page. Its sections, text and buttons are what the commands work on. */
  children: ReactNode
  /** Drop it down (or roll it up) from code. When set, your app decides: update it in `onOpenChange`. */
  open?: boolean
  /** It was opened or closed. */
  onOpenChange?: (open: boolean) => void
  /** Key that drops it. Default the backtick. */
  hotkey?: string
  /** `cd` was used. Hand this to your router. */
  onNavigate?: (path: string) => void
  /** What counts as a section. */
  selector?: string
  /** First line of text in the console. */
  greeting?: string
  /** Text colour. */
  textColor?: string
  /** Background colour. */
  screenColor?: string
  /** Height when open, in percent of the page. Default 68. */
  height?: number
  /** Show the ring that hangs from the top edge. Default true. */
  handle?: boolean
  className?: string
  style?: CSSProperties
}

interface Line {
  text: string
  kind?: 'in' | 'dim' | 'bad'
}
const mono = '600 13px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace'
const slug = (s: string) => s.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 24)
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))

/**
 * A console on a pull cord. Tug the ring, or press the backtick key, and it
 * drops over the page it is made of: `ls` lists the real sections, `cat` reads
 * one out, `open` presses a real button, and `rm` makes a section fall right
 * off the page until you put it back. Closing restores everything.
 */
export function DropdownPageTerminal({
  children,
  open,
  onOpenChange,
  hotkey = '`',
  onNavigate,
  selector = 'section,article,header,footer,[data-section]',
  greeting = 'You are inside the page. Mind the wires.',
  textColor = '#8dffb0',
  screenColor = '#07130d',
  height = 68,
  handle = true,
  className,
  style,
  ...schedule
}: DropdownPageTerminalProps) {
  const enabled = useEnabled(schedule)
  const reduced = useReducedMotion()
  const [own, setOn] = useState(false)
  const on = open ?? own // the app decides when it passes `open`
  const change = useRef(onOpenChange)
  change.current = onOpenChange
  const [lines, setLines] = useState<Line[]>([])
  const [names, setNames] = useState<string[]>([])
  const [text, setText] = useState('')
  const host = useRef<HTMLDivElement | null>(null)
  const page = useRef<HTMLDivElement | null>(null)
  const slab = useRef<HTMLDivElement | null>(null)
  const log = useRef<HTMLDivElement | null>(null)
  const input = useRef<HTMLInputElement | null>(null)
  const s = useRef({ before: null as Element | null, past: [] as string[], at: 0, y0: 0, drag: false, moved: false, gone: new Map<HTMLElement, Animation>() }).current
  const live = enabled && on

  const toggle = (next: boolean) => {
    setOn(next)
    change.current?.(next)
  }
  /** Sections by name: `data-section`, then `id`, then the first heading. */
  const sections = () => {
    const found = new Map<string, HTMLElement>()
    for (const el of page.current?.querySelectorAll<HTMLElement>(selector) ?? []) {
      const base = slug(el.dataset.section || el.id || el.querySelector('h1,h2,h3,h4')?.textContent || el.tagName)
      let name = base
      for (let n = 2; found.has(name); n++) name = `${base}-${n}`
      found.set(name, el)
    }
    return found
  }
  const restore = (one?: HTMLElement) => {
    for (const [el, fall] of s.gone) {
      if (one && el !== one) continue
      s.gone.delete(el)
      el.inert = false
      if (reduced) fall.cancel()
      else {
        fall.updatePlaybackRate(-1.6)
        fall.play()
        fall.finished.then(() => fall.cancel(), () => {})
      }
    }
  }

  useEffect(() => {
    if (!enabled) return
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && on) return toggle(false)
      if (e.key !== hotkey || e.ctrlKey || e.metaKey || e.altKey) return
      if (typing(e.target) && e.target !== input.current) return
      e.preventDefault()
      toggle(!on)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [enabled, on, hotkey])

  useEffect(() => {
    if (!live) return
    s.before = document.activeElement
    const list = [...sections().keys()]
    setNames(list)
    setLines([{ text: greeting }, { text: `${list.length} sections found. Type help, or press a command below.`, kind: 'dim' }])
    input.current?.focus({ preventScroll: true })
    return () => {
      restore()
      ;(s.before as HTMLElement | null)?.focus?.({ preventScroll: true })
    }
  }, [live])
  useEffect(
    () => () => {
      for (const [el, fall] of s.gone) {
        el.inert = false
        fall.cancel()
      }
      s.gone.clear()
    },
    [],
  )
  useEffect(() => {
    log.current?.scrollTo(0, 1e6)
  }, [lines])

  const run = (raw: string) => {
    const line = raw.trim()
    const say: Line[] = [{ text: line, kind: 'in' }]
    const print = (t: string, kind?: Line['kind']) => say.push({ text: t, kind })
    const [cmd = '', ...rest] = line.split(/\s+/)
    const arg = rest.join(' ').replace(/^["']|["']$/g, '')
    const all = sections()
    const pick = () => {
      const el = all.get(slug(arg)) ?? [...all].find(([n]) => arg && n.startsWith(slug(arg)))?.[1]
      if (!el) print(arg ? `${cmd}: no section called "${arg}"` : `${cmd}: which section?`, 'bad')
      return el
    }
    const press = () => [...(page.current?.querySelectorAll<HTMLElement>('button,a,[role=button]') ?? [])]
    switch (cmd.toLowerCase()) {
      case '':
        break
      case 'help':
        print('ls            list the sections of this page')
        print('cat <name>    read one out')
        print('rm <name>     let it drop off the page')
        print('undo          put everything back')
        print('open <name>   press a button or link')
        print('cd <path>     go somewhere else')
        print('clear, exit')
        break
      case 'ls':
        for (const [n, el] of all) print(`${s.gone.has(el) ? 'x' : '-'} ${n.padEnd(20)} ${(el.textContent ?? '').trim().split(/\s+/).length} words`)
        press().forEach((b) => b.textContent?.trim() && print(`* ${slug(b.textContent)}`, 'dim'))
        break
      case 'cat': {
        const el = pick()
        if (el) print(el.innerText.replace(/\n{2,}/g, '\n').trim())
        break
      }
      case 'rm': {
        const el = pick()
        if (!el) break
        if (s.gone.has(el)) {
          print('It is already on the floor.', 'dim')
          break
        }
        // one nail gives, it swings, then it falls
        const deep = (host.current?.offsetHeight ?? 400) + 80
        const side = Math.random() < 0.5 ? 1 : -1
        const fall = el.animate(
          reduced
            ? [{ opacity: 1 }, { opacity: 0 }]
            : [
                { transform: 'none', transformOrigin: side > 0 ? '0 0' : '100% 0', easing: 'ease-in' },
                { transform: `rotate(${side * 13}deg)`, transformOrigin: side > 0 ? '0 0' : '100% 0', offset: 0.24, easing: 'ease-in-out' },
                { transform: `rotate(${side * 6}deg)`, transformOrigin: side > 0 ? '0 0' : '100% 0', offset: 0.42, easing: 'cubic-bezier(.5,0,1,.6)' },
                { transform: `translateY(${deep}px) rotate(${side * 34}deg)`, transformOrigin: side > 0 ? '0 0' : '100% 0' },
              ],
          { duration: reduced ? 1 : 1050, fill: 'forwards' },
        )
        el.inert = true
        s.gone.set(el, fall)
        print('Timber! Type undo to put it back.')
        break
      }
      case 'undo':
        print(s.gone.size ? 'Good as new.' : 'Nothing to put back.', 'dim')
        restore()
        break
      case 'open': {
        const hit = press().find((b) => arg && slug(b.textContent ?? '').startsWith(slug(arg)))
        if (hit) {
          print(`Pressed "${hit.textContent?.trim()}"`)
          hit.click()
        } else print(arg ? `open: no button called "${arg}"` : 'open: which button?', 'bad')
        break
      }
      case 'cd':
        if (!arg) print('cd: where to?', 'bad')
        else {
          print(`Off to ${arg}`)
          onNavigate?.(arg)
        }
        break
      case 'clear':
        return setLines([])
      case 'exit':
        return toggle(false)
      default:
        print(`${cmd}: never heard of it. Try help.`, 'bad')
    }
    if (line) s.past.push(line)
    s.at = s.past.length
    setLines((l) => [...l, ...say].slice(-120))
  }

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      if (e.nativeEvent.isComposing || e.keyCode === 229) return
      run(text)
      setText('')
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      s.at = clamp(s.at + (e.key === 'ArrowUp' ? -1 : 1), 0, s.past.length)
      setText(s.past[s.at] ?? '')
    } else if (e.key === 'Tab' && / \S/.test(text)) {
      const [cmd, part] = text.split(' ')
      const full = names.find((n) => n.startsWith(part))
      if (!full) return
      e.preventDefault()
      setText(`${cmd} ${full}`)
    }
  }

  /* the ring: pull it down or push it up, or just press it */
  const full = () => slab.current?.offsetHeight ?? 1
  const down = (e: PointerEvent) => {
    if (e.button) return
    e.currentTarget.setPointerCapture(e.pointerId)
    s.drag = true
    s.moved = false
    s.y0 = e.clientY
  }
  const pull = (e: PointerEvent) => {
    const el = slab.current
    if (!s.drag || !el) return
    const dy = e.clientY - s.y0
    if (Math.abs(dy) > 4) s.moved = true
    if (!s.moved) return
    const y = clamp((on ? 0 : -full()) + dy, -full(), 14)
    el.style.transition = 'none'
    el.style.transform = `translateY(${y}px)`
  }
  const drop = (e: PointerEvent) => {
    if (!s.drag) return
    s.drag = false
    if (!s.moved) return
    const dy = e.clientY - s.y0
    const el = slab.current
    if (el) {
      el.style.transition = ease
      el.style.transform = `translateY(${on ? 0 : -100}%)`
    }
    if (on ? dy < -30 : dy > 30) toggle(!on)
  }
  const ease = reduced ? 'none' : on ? 'transform .3s ease-in' : 'transform .5s cubic-bezier(.3,1.35,.5,1)'

  const chips = ['ls', ...(names[0] ? [`cat ${names[0]}`] : []), ...(names.length ? [`rm ${names[names.length - 1]}`, 'undo'] : [])]
  return (
    <div ref={host} className={className} data-antic="" style={{ position: 'relative', overflow: enabled ? 'hidden' : undefined, ...style }}>
      <div ref={page}>{children}</div>
      {enabled && (
        <div
          ref={slab}
          style={{ position: 'absolute', left: 0, right: 0, top: 0, height: `${height}%`, zIndex: 5, transform: `translateY(${live ? 0 : -100}%)`, transition: reduced ? 'none' : live ? 'transform .5s cubic-bezier(.3,1.35,.5,1)' : 'transform .3s ease-in' }}
        >
          <section
            aria-label="Page console"
            data-console=""
            ref={inert(!live)}
            onClick={() => !getSelection()?.toString() && input.current?.focus({ preventScroll: true })}
            style={{
              // a little extra above, so the bounce never shows a gap
              position: 'absolute',
              inset: '-30px 0 0',
              paddingTop: 30,
              display: 'flex',
              flexDirection: 'column',
              boxSizing: 'border-box',
              font: mono,
              color: textColor,
              background: `repeating-linear-gradient(#ffffff08 0 1px,#0000 1px 3px),radial-gradient(ellipse at 50% 40%,color-mix(in srgb,${textColor} 13%,#0000),#0000 75%),${screenColor}`,
              borderBottom: `3px solid ${textColor}`,
              boxShadow: '0 14px 34px #000a',
              textShadow: `0 0 7px color-mix(in srgb,${textColor} 60%,#0000)`,
            }}
          >
            <div ref={log} role="log" style={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', padding: '10px 14px 4px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
              {lines.map((l, i) => (
                <div key={i} style={{ color: l.kind === 'bad' ? '#ff9d8a' : l.kind === 'in' ? '#fff' : undefined, opacity: l.kind === 'dim' ? 0.65 : 1 }}>
                  {l.kind === 'in' ? `> ${l.text}` : l.text}
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '2px 14px 4px' }}>
              <span aria-hidden="true">&gt;</span>
              <input
                ref={input}
                value={text}
                aria-label="Command"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={onKey}
                style={{ flex: 1, minWidth: 0, border: 0, outline: 'none', padding: '3px 0', background: 'none', color: '#fff', caretColor: textColor, font: 'inherit', fontSize: 'max(13px,1em)' }}
              />
            </div>
            <div style={{ display: 'flex', gap: 6, padding: '2px 14px 12px', overflowX: 'auto' }}>
              {chips.map((c) => (
                <button key={c} type="button" onClick={() => run(c)} style={{ font: 'inherit', fontSize: 12, flex: 'none', color: textColor, background: `color-mix(in srgb,${textColor} 14%,#0000)`, border: `1px solid color-mix(in srgb,${textColor} 45%,#0000)`, borderRadius: 5, padding: '2px 9px', cursor: 'pointer' }}>
                  {c}
                </button>
              ))}
            </div>
          </section>
          {handle && (
            <button
              type="button"
              aria-label={live ? 'Roll the console up' : 'Pull the console down'}
              aria-expanded={live}
              onPointerDown={down}
              onPointerMove={pull}
              onPointerUp={drop}
              onPointerCancel={drop}
              onClick={() => !s.moved && toggle(!on)}
              style={{ position: 'absolute', right: 22, top: '100%', width: 40, height: 62, padding: 0, border: 0, background: 'none', cursor: 'grab', touchAction: 'none' }}
            >
              <span style={{ position: 'absolute', left: 18.5, top: 0, width: 3, height: 29, background: 'repeating-linear-gradient(#e9dfc6 0 3px,#a2977c 3px 5px)' }} />
              <span style={{ position: 'absolute', left: 7, top: 27, width: 26, height: 26, boxSizing: 'border-box', borderRadius: '50%', border: `6px solid ${textColor}`, boxShadow: '0 3px 6px #0008,inset 0 2px 3px #0008' }} />
            </button>
          )}
        </div>
      )}
    </div>
  )
}
