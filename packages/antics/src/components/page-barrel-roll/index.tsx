import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { clamp, useEnabled, useReducedMotion, type AnticProps } from '../../core'

export interface PageBarrelRollProps extends AnticProps {
  /** The area that rolls. It keeps working while it turns. */
  children: ReactNode
  /** Do one roll now, without the keys (for a demo button). `false` stops it level. */
  open?: boolean
  /** A roll started (keys) or ended (landed upright, Escape). */
  onOpenChange?: (open: boolean) => void
  /** Key to press twice quickly. Keep the second press held to keep rolling. Default `'r'`. */
  hotkey?: string
  /** `1` rolls clockwise, `-1` anticlockwise. Default 1. */
  direction?: 1 | -1
  /** Length of a single roll, in ms. Default 1100. */
  duration?: number
  /** Shrink while turning so the corners never leave the element's own box. Default true. */
  fit?: boolean
  className?: string
  style?: CSSProperties
}

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))

/**
 * Press R twice and whatever you wrap spins through one full turn. Keep the
 * second press held and it keeps rolling, gathering speed; let go and it
 * coasts round to land exactly upright. Escape stops it level at once.
 */
export function PageBarrelRoll({
  children,
  open,
  onOpenChange,
  hotkey = 'r',
  direction = 1,
  duration = 1100,
  fit = true,
  className,
  style,
  ...schedule
}: PageBarrelRollProps) {
  const enabled = useEnabled(schedule)
  const reduced = useReducedMotion()
  const [on, setOn] = useState(false)
  const host = useRef<HTMLDivElement | null>(null)
  const api = useRef<{ kick: () => void; level: () => void } | null>(null)
  const now = useRef({ on, onOpenChange })
  now.current = { on, onOpenChange }

  useEffect(() => {
    if (open !== undefined) setOn(open)
  }, [open])

  useEffect(() => {
    const el = host.current
    if (!el || !enabled) return
    const dir = direction < 0 ? -1 : 1
    const key = hotkey.toLowerCase()
    let mode = 0 // 0 at rest, 1 spinning with the key held, 2 coasting round to upright, 3 reduced-motion fade
    let a = 0 // angle in degrees
    let w = 0 // degrees per second
    let raf = 0
    let last = 0
    let tap = -1e9
    let W = 1
    let H = 1
    let saved = ''
    let fade: Animation | null = null
    let levelling = false // being stopped early
    // the landing curve: from (a0, w0) to (T, 0) in d seconds
    let a0 = 0
    let w0 = 0
    let T = 0
    let d = 1
    let t = 0

    const set = (next: boolean) => {
      if (now.current.on === next) return
      now.current.on = next
      setOn(next)
      now.current.onOpenChange?.(next)
    }
    const restore = () => {
      cancelAnimationFrame(raf)
      raf = 0
      fade?.cancel()
      fade = null
      if (mode && mode < 3) {
        el.style.transform = saved
        el.style.willChange = ''
      }
      mode = a = w = 0
      levelling = false
    }
    const finish = () => {
      restore()
      set(false)
    }
    const land = (target: number, seconds?: number) => {
      const D = Math.abs(target - a)
      mode = 2
      a0 = a
      w0 = w
      T = target
      t = 0
      // slow enough to ease in from rest, quick enough not to brake hard from speed
      d = seconds ?? clamp((2 * D) / (Math.abs(w) || 1e-3), 0.5, Math.max(0.5, D / 330))
    }
    const tick = (time: number) => {
      const dt = clamp((time - last) / 1000, 0, 0.05)
      last = time
      if (mode === 1) {
        w = clamp(w + dir * 700 * dt, -900, 900)
        a += w * dt
      } else {
        t += dt
        const s = Math.min(t / d, 1)
        const s2 = s * s
        const s3 = s2 * s
        const next = (2 * s3 - 3 * s2 + 1) * a0 + (s3 - 2 * s2 + s) * d * w0 + (3 * s2 - 2 * s3) * T
        if (dt) w = (next - a) / dt
        a = next
        if (s >= 1) return finish()
      }
      const r = (a * Math.PI) / 180
      const c = Math.abs(Math.cos(r))
      const s = Math.abs(Math.sin(r))
      const k = fit ? Math.min(1, W / (W * c + H * s), H / (W * s + H * c)) : 1
      el.style.transform = `rotate(${a.toFixed(2)}deg) scale(${k.toFixed(4)})`
      raf = requestAnimationFrame(tick)
    }
    const begin = () => {
      saved = el.style.transform
      W = el.offsetWidth || 1
      H = el.offsetHeight || 1
      el.style.willChange = 'transform'
      last = performance.now()
      raf = requestAnimationFrame(tick)
    }
    /** One full turn from rest. */
    const kick = () => {
      if (levelling) {
        // asked again while being stopped: carry on into a fresh turn
        levelling = false
        return land(T + dir * 360)
      }
      if (mode) return
      if (reduced) {
        mode = 3
        fade = el.animate?.([{ opacity: 1 }, { opacity: 0.2 }, { opacity: 1 }], { duration: 600, easing: 'ease-in-out' }) ?? null
        if (fade) fade.onfinish = finish
        else finish()
        return
      }
      begin()
      land(dir * 360, Math.max(duration, 100) / 1000)
    }
    /** Stop at the nearest upright, quickly. */
    const level = () => {
      if (mode === 3) restore()
      else if (mode) {
        levelling = true
        land(Math.round((a + w * 0.12) / 360) * 360, 0.35)
      }
    }
    /** The key was let go: coast to the next upright that leaves room to slow down. */
    const release = () => {
      if (mode !== 1) return
      const room = Math.max(180, Math.abs(w) * 0.4)
      land(dir > 0 ? Math.ceil((a + room) / 360) * 360 : Math.floor((a - room) / 360) * 360)
    }

    const onDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (mode) set(false)
        return
      }
      if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.key?.toLowerCase() !== key) return
      if (mode === 2) {
        // pressed again mid-roll: keep it going
        mode = 1
        levelling = false
        set(true)
      }
      else if (!mode) {
        if (e.timeStamp - tap < 450) {
          tap = -1e9
          if (reduced) kick()
          else {
            begin()
            mode = 1
          }
          set(true)
        } else tap = e.timeStamp
      }
    }
    const onUp = (e: KeyboardEvent) => {
      if (e.key?.toLowerCase() === key) release()
    }
    window.addEventListener('keydown', onDown)
    window.addEventListener('keyup', onUp)
    window.addEventListener('blur', release)
    api.current = { kick, level }
    return () => {
      window.removeEventListener('keydown', onDown)
      window.removeEventListener('keyup', onUp)
      window.removeEventListener('blur', release)
      api.current = null
      if (mode) finish()
    }
  }, [enabled, reduced, hotkey, direction, duration, fit])

  useEffect(() => {
    if (on) api.current?.kick()
    else api.current?.level()
  }, [on, enabled])

  return (
    <div ref={host} className={className} style={style} data-antic="">
      {children}
    </div>
  )
}
