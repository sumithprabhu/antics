import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { clamp, rand, useEnabled, useReducedMotion, type AnticProps, inert } from '../../core'
import { isPrimaryPress } from '../../core/press'

export interface WaxSealEnvelopeProps extends AnticProps {
  /** The letter: whatever should come out of the envelope. */
  children: ReactNode
  /** Colour of the paper. Default cream. */
  paperColor?: string
  /** Colour of the wax. Default deep red. */
  waxColor?: string
  /** Colour inside the envelope. Default dark pink. */
  liningColor?: string
  /** One or two letters, or a symbol, pressed into the wax. Default a heart. */
  mark?: string
  /** Who it is addressed to, written on the front. */
  address?: string
  /** Size of the seal in px. Default 74. */
  sealSize?: number
  /** Control it yourself. Leave it out and it opens when the seal breaks. */
  open?: boolean
  /** Called once the letter is out. */
  onOpen?: () => void
  className?: string
  style?: CSSProperties
}

// 0 sealed, 1 seal broken, 2 flap up, 3 letter rising, 4 letter out
const TIMES = [0, 170, 620, 1180]
// the ragged line the wax breaks along, as percentages of the seal
const EDGE = '56% 0, 43% 17%, 58% 31%, 40% 47%, 57% 62%, 44% 80%, 54% 100%'
const HALVES = [`polygon(0 0, ${EDGE}, 0 100%)`, `polygon(100% 0, ${EDGE}, 100% 100%)`]
const CRACKS = ['M56 0 43 17 58 31 40 47 57 62 44 80 54 100', 'M58 31 74 24 82 33', 'M40 47 24 44 14 55', 'M57 62 72 70 78 84', 'M43 17 29 15']
const BLOB = 'M50 3C62 1 70 9 79 13c9 5 15 12 16 23 1 9 4 17 0 26-4 10-7 20-17 26-8 5-17 9-28 9-10 0-20-1-28-8C13 82 5 74 4 63 3 53 2 45 5 35 8 25 15 17 24 11 32 6 41 5 50 3Z'

/**
 * Your content arrives as a sealed letter. Pull across the wax and it cracks
 * and snaps in two, the flap swings up, and the letter slides out and opens
 * into the real thing.
 */
export function WaxSealEnvelope({
  children,
  paperColor = '#f0e2c8',
  waxColor = '#b3202c',
  liningColor = '#7d2a48',
  mark = '♥',
  address = '',
  sealSize = 74,
  open,
  onOpen,
  className,
  style,
  ...schedule
}: WaxSealEnvelopeProps) {
  const enabled = useEnabled(schedule)
  const still = useReducedMotion()
  const [stage, setStage] = useState(0)
  /** How cracked the seal is, 0 to 1. */
  const [crack, setCrack] = useState(0)
  const [box, setBox] = useState({ w: 0, h: 0 })
  const host = useRef<HTMLDivElement | null>(null)
  const letter = useRef<HTMLDivElement | null>(null)
  const crumbs = useRef<HTMLDivElement | null>(null)
  const from = useRef<{ id: number; x: number; y: number } | null>(null)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const cb = useRef(onOpen)
  cb.current = onOpen

  useEffect(() => {
    const el = letter.current
    if (!el) return
    const ro = new ResizeObserver(() => setBox({ w: el.offsetWidth, h: el.offsetHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const stop = () => {
    timers.current.forEach(clearTimeout)
    timers.current = []
  }
  /** The focused part is about to go: keep focus here instead of losing it to the page. */
  const hold = () => {
    if (host.current?.contains(document.activeElement)) host.current.focus({ preventScroll: true })
  }
  const start = () => {
    if (timers.current.length) return
    hold()
    setCrack(1)
    timers.current = TIMES.map((ms, i) =>
      setTimeout(
        () => {
          setStage(i + 1)
          if (i === 3) cb.current?.()
        },
        still ? 0 : ms,
      ),
    )
    if (still) return
    // bits of wax
    for (const bit of crumbs.current?.children ?? []) {
      const x = rand(-90, 90)
      bit.animate(
        [
          { transform: 'none', opacity: 1 },
          { transform: `translate(${x * 0.6}px,${rand(-50, 0)}px) rotate(200deg)`, opacity: 1, offset: 0.35, easing: 'ease-in' },
          { transform: `translate(${x}px,${rand(110, 170)}px) rotate(500deg)`, opacity: 0 },
        ],
        { duration: rand(600, 900), easing: 'ease-out' },
      )
    }
  }
  const seal = () => {
    stop()
    hold()
    setStage(0)
    setCrack(0)
  }

  useEffect(() => {
    if (open) start()
    else if (open === false) seal()
  }, [open])
  useEffect(() => stop, [])
  // the letter is out: hand it the focus the seal had
  useEffect(() => {
    if (stage === 4 && document.activeElement === host.current) letter.current?.focus({ preventScroll: true })
  }, [stage])

  if (!enabled) {
    return (
      <div className={className} style={style}>
        <div ref={letter}>{children}</div>
      </div>
    )
  }

  const { w, h } = box
  const ew = clamp(w * 0.9, 200, 340)
  const eh = ew * 0.62
  // the letter, folded small enough to hide in the envelope
  const k = Math.min((ew * 0.88) / (w || 1), (eh * 0.86) / (h || 1))
  const out = stage === 4
  const ease = (ms: number, curve = 'cubic-bezier(.3,1.2,.4,1)') => (still ? 'none' : `all ${ms}ms ${curve}`)
  const tint = `color-mix(in srgb, ${paperColor} 88%, #6b4210)`

  const grab = (e: PointerEvent) => {
    if (!isPrimaryPress(e)) return
    from.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
    e.currentTarget.setPointerCapture(e.pointerId)
    setCrack((c) => Math.max(c, 0.22))
  }
  const pull = (e: PointerEvent) => {
    const f = from.current
    if (f?.id !== e.pointerId || stage) return
    const d = Math.hypot(e.clientX - f.x, e.clientY - f.y) / (sealSize * 0.7)
    setCrack((c) => clamp(0.22 + d * 0.78, c, 1))
    if (d >= 1) start()
  }
  const layer: CSSProperties = { position: 'absolute', left: 0, top: 0, width: ew, height: eh, borderRadius: 7 }
  const wax = (half: number): CSSProperties => {
    const dir = half ? 1 : -1
    return {
      position: 'absolute',
      inset: 0,
      clipPath: HALVES[half],
      transition: stage ? ease(620, 'cubic-bezier(.5,0,.9,.6)') : 'none',
      transform: stage ? `translate(${dir * 70}px,${eh * 0.95}px) rotate(${dir * 95}deg)` : `translateX(${dir * crack * 2.6}px) rotate(${dir * crack * 3}deg)`,
      opacity: stage > 1 ? 0 : 1,
    }
  }

  /** The back and the front are two layers, with the letter between them. */
  const envelope: CSSProperties = {
    gridArea: '1/1',
    position: 'relative',
    width: ew,
    height: eh,
    perspective: 900,
    transition: ease(560, 'cubic-bezier(.4,0,.7,.4)'),
    transform: out ? 'translateY(130px) scale(.92)' : stage === 3 ? `translateY(${eh * 0.3}px)` : 'none',
    opacity: out ? 0 : 1,
    visibility: out ? 'hidden' : 'visible',
    pointerEvents: stage ? 'none' : 'auto',
  }
  // it swings on its top edge, then stays up behind the letter
  const flap = (
    <div
      style={{
        ...layer,
        height: eh * 0.62,
        transformOrigin: '50% 0',
        transformStyle: 'preserve-3d',
        transition: ease(500, 'cubic-bezier(.4,0,.3,1)'),
        transform: `rotateX(${stage > 1 ? 180 : stage ? 24 : crack * 9}deg)`,
      }}
    >
      {[paperColor, liningColor].map((fill, i) => (
        <svg key={i} viewBox="0 0 100 62" preserveAspectRatio="none" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', backfaceVisibility: 'hidden', transform: i ? 'rotateX(180deg) scaleY(-1)' : undefined }}>
          <path d="M2 0H98Q100 0 99 2L54 58Q50 63 46 58L1 2Q0 0 2 0Z" fill={fill} transform={i ? 'translate(0 62) scale(1 -1)' : undefined} />
          <path d="M2 0H98Q100 0 99 2L54 58Q50 63 46 58L1 2Q0 0 2 0Z" fill="none" stroke="rgba(70,35,0,.35)" transform={i ? 'translate(0 62) scale(1 -1)' : undefined} />
        </svg>
      ))}
    </div>
  )

  return (
    <div ref={host} tabIndex={-1} data-antic="" className={className} style={{ outline: 'none', position: 'relative', display: 'grid', placeItems: 'center', minHeight: eh, ...style }}>
      <div
        ref={inert(!out, letter)}
        tabIndex={-1}
        style={{
          outline: 'none',
          width: '100%',
          gridArea: '1/1',
          zIndex: out ? 5 : 2,
          position: 'relative',
          transition: ease(out ? 620 : 520),
          transform: out ? 'none' : `translateY(${stage === 3 ? -eh * 0.34 : eh * 0.02}px) scale(${k})`,
          opacity: w ? 1 : 0,
        }}
      >
        {children}
      </div>
      <div aria-hidden={out} style={{ ...envelope, zIndex: 1 }}>
        {/* inside of the back */}
        <div style={{ ...layer, background: `linear-gradient(rgba(0,0,0,.35), rgba(0,0,0,.1)), repeating-linear-gradient(45deg, rgba(255,255,255,.13) 0 2px, transparent 2px 11px), ${liningColor}`, boxShadow: '0 14px 30px rgba(0,0,0,.35)' }} />
        {stage > 2 && flap}
      </div>
      <div aria-hidden={out} style={{ ...envelope, zIndex: 3 }}>
        {/* the pocket, in front of the letter */}
        <svg viewBox="0 0 100 62" preserveAspectRatio="none" style={{ ...layer, zIndex: 3, overflow: 'visible' }}>
          <path d="M1.500 0 50 37 98.500 0Q100 .5 100 2V60Q100 62 98 62H2Q0 62 0 60V2Q0 .5 1.500 0Z" fill={paperColor} />
          <path d="M0 2V60Q0 61 1 62L52 33Z" fill="rgba(255,255,255,.14)" />
          <path d="M100 2V60Q100 61 99 62L48 33Z" fill="rgba(80,50,10,.1)" />
          <path d="M1 62 46 29.500Q50 27 54 29.500L99 62Z" fill={tint} />
          <path d="M1 62 46 29.500Q50 27 54 29.500L99 62" fill="none" stroke="rgba(255,255,255,.55)" strokeWidth=".5" />
        </svg>
        {address && <span style={{ position: 'absolute', zIndex: 3, left: 0, right: 0, bottom: eh * 0.07, textAlign: 'center', color: '#5a3b18', font: `italic 600 ${ew * 0.055}px Georgia,serif` }}>{address}</span>}
        {stage < 3 && flap}
        <button
          type="button"
          aria-label="Break the seal and open the letter"
          disabled={stage > 0}
          onPointerDown={grab}
          onPointerMove={pull}
          onPointerUp={() => (from.current = null)}
          onClick={() => start()}
          style={{
            position: 'absolute',
            zIndex: 6,
            left: ew / 2 - sealSize / 2,
            top: eh * 0.56 - sealSize / 2,
            width: sealSize,
            height: sealSize,
            padding: 0,
            border: 0,
            borderRadius: '50%',
            background: 'none',
            cursor: 'grab',
            touchAction: 'none',
            filter: 'drop-shadow(0 3px 4px rgba(50,10,0,.5))',
          }}
        >
          {[0, 1].map((half) => (
            <span key={half} style={wax(half)}>
              <Wax color={waxColor} mark={mark} crack={crack} />
            </span>
          ))}
          <span ref={crumbs as never} aria-hidden="true">
            {Array.from({ length: 10 }, (_, i) => (
              <i key={i} style={{ position: 'absolute', left: `${35 + ((i * 37) % 30)}%`, top: `${20 + i * 6}%`, width: 5 + (i % 3) * 2, height: 5, borderRadius: 2, background: waxColor, opacity: 0 }} />
            ))}
          </span>
        </button>
      </div>
    </div>
  )
}

/** The whole seal; each half shows its own side of it. */
function Wax({ color, mark, crack }: { color: string; mark: string; crack: number }) {
  return (
    <svg viewBox="0 0 100 100" width="100%" height="100%" style={{ display: 'block' }}>
      <path d={BLOB} fill={color} />
      <path d={BLOB} fill="none" stroke="rgba(255,255,255,.35)" strokeWidth="2.5" transform="translate(3 3.500) scale(.94)" strokeDasharray="70 230" strokeDashoffset="70" strokeLinecap="round" />
      <path d={BLOB} fill="none" stroke="rgba(0,0,0,.25)" strokeWidth="4" transform="translate(2 1) scale(.96)" strokeDasharray="120 180" strokeDashoffset="-40" />
      <circle cx="50" cy="50" r="31" fill="rgba(0,0,0,.2)" />
      <circle cx="50" cy="51.500" r="30" fill={color} />
      <circle cx="50" cy="51.500" r="30" fill="rgba(0,0,0,.1)" />
      <path d="M24 66A31 31 0 0 0 76 66" fill="none" stroke="rgba(255,255,255,.4)" strokeWidth="1.800" />
      <g textAnchor="middle" fontFamily="Georgia,serif" fontWeight="700" fontSize={mark.length > 1 ? 26 : 38}>
        <text x="50" y="65" fill="rgba(255,255,255,.35)">{mark}</text>
        <text x="50" y="63.500" fill="rgba(30,0,0,.6)">{mark}</text>
      </g>
      <g fill="none" stroke="rgba(35,0,0,.85)" strokeWidth="2.200" strokeLinejoin="round">
        {CRACKS.map((d, i) => (
          <path key={i} d={d} pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - clamp(crack * 1.5 - i * 0.12, 0, 1)} opacity={crack ? 1 : 0} />
        ))}
      </g>
    </svg>
  )
}
