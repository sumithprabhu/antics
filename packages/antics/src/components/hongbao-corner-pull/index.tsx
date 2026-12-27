import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, TAU, clamp, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame, inert } from '../../core'

export interface HongbaoCornerPullProps extends AnticProps {
  /** The card the envelope is tucked behind. */
  children: ReactNode
  /** What is written on the slip inside: a greeting, a code, a link. */
  message?: ReactNode
  /** Paper colour. Default `"#e02432"`. */
  color?: string
  /** Colour of the gold print and the coins. Default `"#ffd055"`. */
  goldColor?: string
  /** One or two characters printed on the seal. Default `"福"`. */
  seal?: string
  /** Coins inside, up to 40. Default 26. */
  coins?: number
  /** Where it peeks out along the top edge, 0 to 1. Default 0.8. */
  position?: number
  /** Called when it is opened. */
  onOpen?: () => void
  className?: string
  style?: CSSProperties
}

const W = 106
const H = 146
const TOP = 250
const SIDE = 60
const FLOOR = 70
const PEEK = 58

/**
 * A red envelope peeks out from behind a card. Pull it up and it comes free
 * and stands on the edge; tap it, or tear along the top, and the flap flies
 * off, the slip rises and gold coins pour out and roll along the card.
 */
export function HongbaoCornerPull({
  children,
  message = 'Good luck and good fortune',
  color = '#e02432',
  goldColor = '#ffd055',
  seal = '福',
  coins = 26,
  position = 0.8,
  onOpen,
  className,
  style,
  ...schedule
}: HongbaoCornerPullProps) {
  const enabled = useEnabled(schedule)
  const gradientId = `hb-${useId().replace(/:/g, '')}`
  const [stage, setStage] = useState<'tucked' | 'out' | 'open'>('tucked')
  const box = useRef<HTMLDivElement>(null)
  const flap = useRef<HTMLDivElement>(null)
  const slip = useRef<HTMLDivElement>(null)
  const s = useRef({
    stage,
    // offset of the envelope from its tucked place, and its tilt
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    a: 0.13,
    held: false,
    sx: 0,
    sy: 0,
    from: 0,
    moved: 0,
    tear: 0,
    tearing: false,
    lift: 0,
    left: 0,
    owed: 0,
    fly: 0,
    coins: [] as { x: number; y: number; vx: number; vy: number; a: number; spin: number; r: number; rest: number }[],
  }).current
  const go = (next: typeof stage) => {
    s.stage = next
    setStage(next)
  }

  const draw = ({ ctx, w, h, dt, pointer, reduced }: Frame) => {
    if (!w) return false // hidden or not laid out yet
    const el = box.current
    if (!el || !flap.current || !slip.current) return false
    const bw = w - SIDE * 2
    const out = -(H - PEEK) - 2 // standing on the edge
    const cx = SIDE + clamp(bw * position, W / 2, bw - W / 2)
    const e = (rate: number) => (reduced ? 1 : Math.min(1, dt * rate))

    if (s.held) {
      const dx = pointer.x - s.sx
      const dy = pointer.y - s.sy
      s.moved = Math.max(s.moved, Math.hypot(dx, dy))
      if (s.stage === 'tucked') {
        // it slides up out of its pocket, and only then moves freely
        const y = clamp(dy, out - 40, 0)
        const free = clamp((-y - 60) / 40, 0, 1)
        s.y += (y - s.y) * e(26)
        s.x += (clamp(dx, -90, 60) * free - s.x) * e(26)
        s.a += (0.13 * (1 - free) + clamp(pointer.vx * 0.0004, -0.3, 0.3) - s.a) * e(12)
      } else if (s.stage === 'out') {
        // a finger along the top edge tears it
        if (s.tearing) {
          s.tear = clamp(Math.abs(dx) / (W * 0.75), 0, 1)
          if (s.tear === 1) open()
        } else {
          s.x += (clamp(s.from + dx, -cx + SIDE + W / 2, w - SIDE - W / 2 - cx) - s.x) * e(26)
          s.y += (clamp(out + dy, out - 60, out) - s.y) * e(26)
          s.a += (clamp(pointer.vx * 0.0004, -0.3, 0.3) - s.a) * e(12)
        }
      }
      if (!pointer.down) {
        s.held = false
        if (s.moved < 5) tap()
        else if (s.stage === 'tucked' && s.y < -46) go('out')
        else if (s.tear && s.stage === 'out') {
          if (s.tear > 0.45) open()
          else s.tear = 0
        }
        s.vy = 0
      }
    } else {
      const ty = s.stage === 'tucked' ? 0 : out
      if (reduced) s.y = ty
      else {
        s.vy += ((ty - s.y) * 190 - s.vy * 15) * dt
        s.y += s.vy * dt
        if (s.stage !== 'tucked' && s.y > out) {
          s.y = out
          s.vy *= -0.3
        }
      }
      if (s.stage === 'tucked') s.x += (0 - s.x) * e(8)
      s.a += ((s.stage === 'tucked' ? 0.13 : 0) - s.a) * e(9)
    }
    const shake = s.left > 0 && !reduced ? Math.sin(s.left * 90) * 0.02 : 0
    el.style.transform = `translate(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px) rotate(${(s.a + shake).toFixed(4)}rad)`

    /* flap: tears from one side, then flies off */
    const opened = s.stage === 'open'
    if (opened) s.fly = reduced ? 1 : Math.min(1, s.fly + dt * 1.6)
    flap.current.style.transform = s.fly
      ? `translate(${(s.fly * 90).toFixed(1)}px,${(-150 * s.fly + 230 * s.fly * s.fly).toFixed(1)}px) rotate(${(s.fly * 5).toFixed(2)}rad)`
      : `rotate(${(-s.tear * 0.5).toFixed(3)}rad)`
    flap.current.style.opacity = String(1 - s.fly ** 3)
    s.lift += ((opened ? 1 : 0) - s.lift) * e(5)
    slip.current.style.transform = `translateY(${(-s.lift * 74).toFixed(1)}px)`

    /* coins */
    const mx = cx + s.x
    const my = TOP - H + 10
    if (s.left > 0) {
      s.owed += dt * 30
      for (; s.owed > 1 && s.left > 0; s.owed--) {
        s.left--
        s.coins.push({ x: mx + rand(-28, 28), y: my, vx: rand(-190, 190), vy: rand(-430, -200), a: rand(0, TAU), spin: rand(-9, 9), r: rand(6.5, 9), rest: 0 })
      }
      if (s.left <= 0) s.owed = 0
    }
    ctx.clearRect(0, 0, w, h)
    for (let i = s.coins.length - 1; i >= 0; i--) {
      const c = s.coins[i]
      const y0 = c.y
      if (reduced) c.rest += 0
      else {
        c.vy += 1150 * dt
        c.x += c.vx * dt
        c.y += c.vy * dt
        c.a += c.spin * dt
      }
      const on = c.x > SIDE - 2 && c.x < w - SIDE + 2
      if (on && c.vy > 0 && y0 + c.r <= TOP + 3 && c.y + c.r >= TOP) {
        c.y = TOP - c.r
        c.vy = c.vy > 70 ? c.vy * -0.42 : 0
        // rolls on its edge
        c.spin = c.vx / c.r
        c.vx *= Math.exp(-dt * 0.7)
        c.rest += dt
        if (Math.abs(c.vx) < 7) c.vx = 0
      }
      for (let j = 0; j < i; j++) {
        const o = s.coins[j]
        const dx = c.x - o.x
        const gap = c.r + o.r
        if (c.rest && o.rest && Math.abs(dx) < gap && Math.abs(c.y - o.y) < gap * 0.6) {
          // they knock each other along instead of overlapping
          const p = (gap - Math.abs(dx)) * 0.25 * (Math.sign(dx) || 1)
          c.x += p
          o.x -= p
          const v = (c.vx - o.vx) * 0.3
          c.vx -= v
          o.vx += v
        }
      }
      const k = Math.min(1, (h - c.y) / 30, (c.x + 6) / 20, (w + 6 - c.x) / 20, (6 - c.rest) * 2)
      if (k <= 0) {
        s.coins.splice(i, 1)
        continue
      }
      ctx.save()
      ctx.translate(c.x, c.y)
      ctx.globalAlpha = k
      // tumbles in the air, faces you while it rolls
      if (!c.rest) ctx.scale(1, 0.35 + 0.65 * Math.abs(Math.cos(c.a * 0.7)))
      ctx.rotate(c.a)
      ctx.fillStyle = goldColor
      ctx.beginPath()
      ctx.arc(0, 0, c.r, 0, TAU)
      ctx.rect(c.r * 0.28, -c.r * 0.28, -c.r * 0.56, c.r * 0.56)
      ctx.fill('evenodd')
      ctx.strokeStyle = 'rgba(120,60,0,.55)'
      ctx.lineWidth = 1.2
      ctx.stroke()
      ctx.strokeStyle = 'rgba(255,255,255,.75)'
      ctx.beginPath()
      ctx.arc(0, 0, c.r * 0.76, 2.6, 4.4)
      ctx.stroke()
      ctx.restore()
    }
    if (reduced) return false
    return s.held || s.left > 0 || s.coins.length > 0 || Math.abs(s.vy) > 2 || (opened && s.fly < 1) || Math.abs((opened ? 1 : 0) - s.lift) > 0.004 || (s.stage === 'tucked' && Math.abs(s.x) + Math.abs(s.y) > 0.5) || (s.stage !== 'tucked' && Math.abs(s.a) > 0.003)
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)
  const open = () => {
    if (s.stage === 'open') return
    s.held = false
    s.tear = 1
    s.left = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : clamp(Math.round(coins), 0, 40)
    go('open')
    onOpen?.()
  }
  const tap = () => {
    if (s.stage === 'tucked') go('out')
    else if (s.stage === 'out') open()
    else {
      // tuck a fresh one behind the card
      s.fly = s.tear = s.left = 0
      go('tucked')
    }
    wake()
  }
  useEffect(
    () => () => {
      s.held = false
      s.coins = []
    },
    [enabled],
  )

  const gold = `color-mix(in srgb, ${goldColor} 70%, transparent)`
  const label = { tucked: 'Pull out the red envelope', out: 'Open the red envelope', open: 'Put the envelope back' }[stage]
  return (
    <AnticHost canvasRef={ref} bleed={[TOP, SIDE, FLOOR, SIDE]} className={className} style={{ isolation: 'isolate', ...style }}>
      <div style={{ position: 'relative', zIndex: 1 }}>{children}</div>
      {enabled && (
        <div
          ref={box}
          style={{
            position: 'absolute',
            top: -PEEK,
            left: `clamp(0px, calc(${position * 100}% - ${W / 2}px), calc(100% - ${W}px))`,
            width: W,
            height: H,
            zIndex: stage === 'tucked' ? 0 : 2,
            transformOrigin: '50% 100%',
            filter: 'drop-shadow(0 5px 9px #0006)',
          }}
        >
          <div style={{ position: 'absolute', inset: 0, borderRadius: 9, background: color }}>
            <div style={{ position: 'absolute', inset: 0, borderRadius: 9, background: '#0006' }} />
          </div>
          <div
            ref={inert(stage !== 'open', slip)}
            aria-hidden={stage !== 'open'}
            style={{ position: 'absolute', left: 7, right: 7, top: 6, height: 128, borderRadius: 6, padding: '9px 7px', boxSizing: 'border-box', background: 'linear-gradient(#fffaf0,#ffe9bd)', color: '#8c1a1f', fontSize: 13, fontWeight: 700, lineHeight: 1.25, textAlign: 'center', overflowWrap: 'anywhere' }}
          >
            {message}
          </div>
          <div style={{ position: 'absolute', inset: '26px 0 0', borderRadius: '0 0 9px 9px', background: color, overflow: 'hidden' }}>
            <svg viewBox="0 0 106 120" width="106" height="120" aria-hidden="true" style={{ display: 'block' }}>
              <g fill="none" stroke={gold} strokeWidth="1.5">
                {[0, 1, 2].map((r) => [-1, 0, 1, 2, 3].map((c) => [15, 10, 5].map((q) => <path key={`${r}${c}${q}`} d={`M${c * 30 + (r % 2) * 15 - q} ${82 + r * 15}a${q} ${q} 0 0 1 ${q * 2} 0`} />)))}
              </g>
              <path d="M5 0V114H101V0" fill="none" stroke={goldColor} strokeWidth="1.6" />
              <path d="M0 0H106V120H0z" fill={`url(#${gradientId})`} />
              <defs>
                <linearGradient id={gradientId}>
                  <stop offset="0" stopColor="#fff" stopOpacity=".18" />
                  <stop offset=".3" stopColor="#fff" stopOpacity="0" />
                  <stop offset="1" stopColor="#300" stopOpacity=".35" />
                </linearGradient>
              </defs>
            </svg>
            <div style={{ position: 'absolute', left: 31, top: 24, width: 44, height: 44, borderRadius: '50%', background: `radial-gradient(circle at 35% 30%,#fff8,#fff0 60%),${goldColor}`, color, display: 'grid', placeItems: 'center', fontSize: 25, fontWeight: 800, lineHeight: 1, boxShadow: `0 0 0 3px ${color},0 0 0 4.5px ${goldColor}` }}>{seal}</div>
          </div>
          <div ref={flap} style={{ position: 'absolute', inset: '0 0 auto', height: 40, transformOrigin: '100% 100%' }}>
            <div style={{ height: 40, boxSizing: 'border-box', borderRadius: '9px 9px 50% 50% / 9px 9px 14px 14px', background: `linear-gradient(#ffffff30,#ffffff00 60%,#00000030),${color}`, borderBottom: `2px solid ${goldColor}`, boxShadow: '0 2px 4px #0005' }} />
          </div>
          <button
            type="button"
            aria-label={label}
            onPointerDown={(e) => {
              if (e.button) return
              const c = ref.current!.getBoundingClientRect()
              s.held = true
              s.moved = 0
              s.sx = e.clientX - c.left
              s.sy = e.clientY - c.top
              s.from = s.x
              s.tearing = s.stage === 'out' && e.clientY < e.currentTarget.getBoundingClientRect().top + 46
            }}
            onClick={(e) => {
              if (!e.detail) tap() // pointer presses are handled while drawing
            }}
            style={{ position: 'absolute', inset: 0, width: '100%', padding: 0, border: 0, borderRadius: 9, background: 'none', cursor: stage === 'tucked' ? 'grab' : 'pointer', touchAction: 'none' }}
          />
        </div>
      )}
    </AnticHost>
  )
}
