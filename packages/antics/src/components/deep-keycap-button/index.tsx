import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { clamp, useEnabled, useReducedMotion, type AnticProps } from '../../core'

export interface DeepKeycapButtonProps extends AnticProps, Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'color'> {
  /** What is printed on the key. */
  children?: ReactNode
  /** Colour of the cap. */
  color?: string
  /** Colour of the printing. */
  legendColor?: string
  /** Colour of the light that floods out when the key bottoms out. */
  glow?: string
  /** Height of the key in px; it is at least this wide too. Default 76. */
  size?: number
  /** How far it sinks, in px. Default 16. */
  travel?: number
  /** Play a clack at the bottom and a tick on the way up. Default false. */
  sound?: boolean
  /** Loudness of the sound, 0 to 1. Default 0.5. */
  volume?: number
  /** A key on the real keyboard that presses this one, such as `"g"`. Ignored while typing in a field. */
  hotkey?: string
}

/** A short filtered noise burst with a thump under it. */
function clack(audio: AudioContext, loud: number, low: boolean) {
  const t = audio.currentTime
  const out = audio.createGain()
  out.gain.value = loud
  out.connect(audio.destination)
  const n = audio.createBuffer(1, audio.sampleRate * 0.03, audio.sampleRate)
  const d = n.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 4
  const hiss = audio.createBufferSource()
  hiss.buffer = n
  const tone = audio.createBiquadFilter()
  tone.type = 'bandpass'
  tone.frequency.value = low ? 1900 : 3600
  hiss.connect(tone).connect(out)
  hiss.start(t)
  if (!low) return
  const osc = audio.createOscillator()
  const env = audio.createGain()
  osc.frequency.setValueAtTime(190, t)
  osc.frequency.exponentialRampToValueAtTime(70, t + 0.07)
  env.gain.setValueAtTime(0.7, t)
  env.gain.exponentialRampToValueAtTime(0.001, t + 0.09)
  osc.connect(env).connect(out)
  osc.start(t)
  osc.stop(t + 0.1)
}

/**
 * A button that is a tall keycap with real travel. It sinks under the press,
 * bottoms out with a jolt and a flood of light, stays down while you hold it
 * and springs back up. Space, Enter or its own hotkey drive the same travel.
 */
export function DeepKeycapButton({
  children,
  color = '#f4f1ea',
  legendColor = '#2a2e3b',
  glow = '#4de1ff',
  size = 76,
  travel = 16,
  sound = false,
  volume = 0.5,
  hotkey,
  active,
  from,
  to,
  className,
  style,
  ...button
}: DeepKeycapButtonProps) {
  const enabled = useEnabled({ active, from, to })
  const reduced = useReducedMotion()
  const host = useRef<HTMLSpanElement | null>(null)
  const cap = useRef<HTMLButtonElement | null>(null)
  const tune = useRef({ travel, sound, volume })
  tune.current = { travel, sound, volume }

  useEffect(() => {
    const el = cap.current
    const box = host.current
    if (!el || !box || !enabled) return
    let y = 0 // 0 up, 1 bottomed out
    let v = 0
    let lit = 0
    let jolt = 0
    let down = false
    let until = 0
    let raf = 0
    let last = 0
    let audio: AudioContext | undefined

    const say = (low: boolean) => {
      if (audio) clack(audio, tune.current.volume * (low ? 0.6 : 0.25), low)
    }
    const paint = () => {
      const { travel } = tune.current
      el.style.transform = y ? `translateY(${(y * travel).toFixed(2)}px)` : ''
      box.style.transform = jolt ? `translateY(${jolt.toFixed(2)}px)` : ''
      box.style.setProperty('--lit', lit.toFixed(3))
    }
    const tick = (now: number) => {
      raf = 0
      const dt = clamp((now - last) / 1000, 0, 0.033)
      last = now
      const held = down || now < until
      const n = 4
      for (let i = 0; i < n; i++) {
        const q = dt / n
        // a finger pushes hard; the spring brings it back a little too far
        v += ((held ? 1.25 : 0) - y) * (held ? 2600 : 1150) * q
        v *= Math.exp(-q * (held ? 26 : 24))
        const was = y
        y += v * q
        if (y >= 1) {
          y = 1
          if (v > 4) {
            jolt = 3
            lit = 1
            say(true)
          }
          v = 0
        } else if (was > 0.12 && y <= 0.12 && v < 0) say(false)
      }
      jolt = Math.abs(jolt) < 0.05 ? 0 : -jolt * Math.exp(-dt * 14) * 0.72
      lit += ((held ? 0.75 : 0) - lit) * (1 - Math.exp(-dt * (held ? 9 : 5)))
      if (!held && Math.abs(y) < 0.003 && Math.abs(v) < 0.05 && lit < 0.01) {
        y = v = lit = jolt = 0
        return paint()
      }
      paint()
      if (down && y === 1 && !jolt && Math.abs(lit - 0.75) < 0.01) return // held at the bottom: nothing moves
      raf = requestAnimationFrame(tick)
    }
    const wake = () => {
      if (reduced) {
        // straight down, straight up
        y = lit = down ? 1 : 0
        return paint()
      }
      if (raf) return
      last = performance.now()
      raf = requestAnimationFrame(tick)
    }
    const press = () => {
      if (down || el.disabled) return
      if (tune.current.sound) audio ??= new AudioContext()
      down = true
      until = performance.now() + 85 // a quick tap still goes all the way down
      if (reduced) say(true)
      wake()
    }
    const release = () => {
      if (!down) return
      down = false
      wake()
    }
    const onDown = (e: PointerEvent) => !e.button && press()
    const onKey = (e: KeyboardEvent) => !e.repeat && (e.key === ' ' || e.key === 'Enter') && press()
    const typing = (e: KeyboardEvent) => (e.target as Element).closest?.('input,textarea,select,[contenteditable]')
    const mine = (e: KeyboardEvent) => !!hotkey && e.key?.toLowerCase() === hotkey.toLowerCase() && !e.ctrlKey && !e.metaKey && !e.altKey
    let byKey = false
    const hotDown = (e: KeyboardEvent) => {
      if (!mine(e) || e.repeat || typing(e)) return
      byKey = true
      press()
    }
    const hotUp = (e: KeyboardEvent) => {
      if (!mine(e) || !byKey) return
      byKey = false
      release()
      el.click()
    }
    el.addEventListener('pointerdown', onDown)
    el.addEventListener('keydown', onKey)
    el.addEventListener('keyup', release)
    el.addEventListener('blur', release)
    window.addEventListener('pointerup', release)
    window.addEventListener('pointercancel', release)
    window.addEventListener('blur', release)
    window.addEventListener('keydown', hotDown)
    window.addEventListener('keyup', hotUp)
    return () => {
      cancelAnimationFrame(raf)
      audio?.close()
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('keydown', onKey)
      el.removeEventListener('keyup', release)
      el.removeEventListener('blur', release)
      window.removeEventListener('pointerup', release)
      window.removeEventListener('pointercancel', release)
      window.removeEventListener('blur', release)
      window.removeEventListener('keydown', hotDown)
      window.removeEventListener('keyup', hotUp)
      el.style.transform = box.style.transform = ''
      box.style.removeProperty('--lit')
    }
  }, [enabled, reduced, hotkey])

  const mix = (other: string, part: number) => `color-mix(in srgb,${color},${other} ${part}%)`
  const r = size * 0.16
  return (
    <span ref={host} className={className} data-antic="" style={{ position: 'relative', display: 'inline-block', verticalAlign: 'middle', padding: 5, borderRadius: r + 5, ...style }}>
      {/* the hole in the plate, and the light inside it */}
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          top: travel * 0.75,
          borderRadius: r + 5,
          background: '#07080c',
          boxShadow: `inset 0 3px 7px #000,0 0 0 1px #ffffff1f`,
        }}
      />
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          top: travel * 0.75,
          borderRadius: r + 5,
          opacity: 'var(--lit,0)',
          background: `color-mix(in srgb,${glow},transparent 30%)`,
          boxShadow: `0 0 12px 2px ${glow},0 0 46px 6px color-mix(in srgb,${glow},transparent 45%)`,
        }}
      />
      {/* everything below the lip of the hole is hidden, so the cap really goes in */}
      <span style={{ position: 'relative', display: 'block', clipPath: `inset(-60px -60px 0 -60px round 0 0 ${r}px ${r}px)` }}>
        <button
          type="button"
          aria-keyshortcuts={hotkey}
          {...button}
          ref={cap}
          style={{
            position: 'relative',
            display: 'block',
            minWidth: size,
            width: '100%',
            height: size + travel,
            padding: `0 ${size * 0.3}px ${travel + size * 0.1}px`,
            border: 0,
            borderRadius: r,
            font: `700 ${size * 0.27}px system-ui,sans-serif`,
            color: legendColor,
            cursor: 'pointer',
            touchAction: 'manipulation',
            userSelect: 'none',
            WebkitUserSelect: 'none',
            background: `linear-gradient(90deg,#0004,#0000 14%,#0000 86%,#0004),linear-gradient(${mix('#fff', 20)},${mix('#000', 12)} 62%,${mix('#000', 44)})`,
            boxShadow: 'inset 0 1px 0 #fff9',
          }}
        >
          {/* the dished top */}
          <span
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: size * 0.09,
              right: size * 0.09,
              top: size * 0.035,
              height: size * 0.82,
              borderRadius: r * 0.85,
              background: `radial-gradient(120% 95% at 50% 112%,${mix('#fff', 60)},#0000 62%),linear-gradient(${mix('#000', 9)},${color} 60%)`,
              boxShadow: `inset 0 0 0 1px ${mix('#fff', 45)},0 2px 3px #0003`,
            }}
          />
          <span style={{ position: 'relative' }}>{children}</span>
        </button>
      </span>
    </span>
  )
}
