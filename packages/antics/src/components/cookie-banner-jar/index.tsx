import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, TAU, clamp, lerp, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'
import { isCovered } from '../../core/press'

export interface CookieBannerJarProps extends AnticProps {
  /** Your own wording, instead of `title` and `text`. */
  children?: ReactNode
  title?: string
  text?: string
  acceptLabel?: string
  rejectLabel?: string
  /** Called at once when a button is pressed, before any animation. Save the choice here. */
  onChoice?: (choice: 'accept' | 'reject') => void
  /** The banner has gone. */
  onClosed?: () => void
  /** Biscuits on the banner. Default 6. */
  count?: number
  /** Colour of the biscuits. */
  biscuitColor?: string
  /** Colour of the chips in them. */
  chipColor?: string
  /** Colour of the lid of the jar. */
  lidColor?: string
  /** Colour of both buttons. */
  buttonColor?: string
  buttonTextColor?: string
  className?: string
  style?: CSSProperties
}

interface Biscuit {
  x: number
  y: number
  vx: number
  vy: number
  a: number
  va: number
  /** Inside the jar. */
  in: boolean
  /** On its way to the jar: time, and where it started. */
  hop: number
  fx: number
  fy: number
  seed: number
}
interface Crumb {
  x: number
  y: number
  vx: number
  vy: number
  r: number
}

const TOP = 178
const SIDE = 10
const R = 19
const JW = 112
const JH = 112
const JX = SIDE + 46 + JW / 2 // middle of the jar
/** Three small arcs to a bite. */
const BITES = [[0.95, -0.75], [0.65, -0.4], [1.1, -0.25], [-0.15, -1], [-0.45, -0.7], [0.15, -0.6], [0.95, 0.3], [0.5, 0.2], [0.75, 0.65]]
const LAST = 2 // seconds from either button to the banner leaving

/**
 * A cookie banner with a biscuit jar on top. Until you decide you can pick the
 * biscuits up, throw them about and drop them in. "Reject" sends them all into
 * the jar and shuts the lid; "Accept" eats one, crumbs and all. The buttons
 * are the same size and colour, work straight away and take equally long.
 */
export function CookieBannerJar({
  children,
  title = 'Fancy a cookie?',
  text = 'We would like to count visits with cookies. The site works just as well without them.',
  acceptLabel = 'Accept',
  rejectLabel = 'Reject',
  onChoice,
  onClosed,
  count = 6,
  biscuitColor = '#d99a4e',
  chipColor = '#4a2a18',
  lidColor = '#e2574c',
  buttonColor = '#ffd166',
  buttonTextColor = '#2a2112',
  className,
  style,
  ...schedule
}: CookieBannerJarProps) {
  const enabled = useEnabled(schedule)
  const [choice, setChoice] = useState<'accept' | 'reject' | null>(null)
  const [gone, setGone] = useState(false)
  const card = useRef<HTMLDivElement | null>(null)
  const onClosedRef = useRef(onClosed)
  onClosedRef.current = onClosed
  const s = useRef({
    list: [] as Biscuit[],
    crumbs: [] as Crumb[],
    held: null as Biscuit | null,
    gx: 0,
    gy: 0,
    was: false,
    w: 0,
    t: 0,
    /** The one being eaten, and the bites so far. */
    snack: null as Biscuit | null,
    bites: 0,
    lid: 0,
    knock: 0,
    calm: 0,
    cursor: '',
  }).current

  const hit = (x: number, y: number) => [...s.list].reverse().find((b) => Math.hypot(x - b.x, y - b.y) < R + 5)

  /** One biscuit at 0, 0. `bites` is how much of it has been eaten. */
  const biscuit = (ctx: CanvasRenderingContext2D, seed: number, bites = 0) => {
    ctx.save()
    for (const [x, y] of BITES.slice(0, bites * 3)) {
      // everything except this bite
      ctx.beginPath()
      ctx.rect(-R * 2, -R * 2, R * 4, R * 4)
      ctx.arc(x * R, y * R, R * 0.46, 0, TAU)
      ctx.clip('evenodd')
    }
    ctx.beginPath()
    for (let i = 0; i <= 22; i++) {
      const a = (i / 22) * TAU
      const r = R * (0.97 + 0.035 * Math.sin(a * 5 + seed))
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r)
    }
    ctx.fillStyle = biscuitColor
    ctx.fill()
    const g = ctx.createRadialGradient(-R * 0.3, -R * 0.35, R * 0.1, 0, 0, R)
    g.addColorStop(0, 'rgba(255,240,205,.55)')
    g.addColorStop(1, 'rgba(90,40,5,.5)')
    ctx.fillStyle = g
    ctx.fill()
    for (let i = 0; i < 6; i++) {
      const a = seed + i * 2.4
      const d = R * (i ? 0.32 + 0.34 * ((i * 0.37 + seed) % 1) : 0.05)
      ctx.fillStyle = chipColor
      ctx.beginPath()
      ctx.ellipse(Math.cos(a) * d, Math.sin(a) * d, 3.6, 2.8, a * 3, 0, TAU)
      ctx.fill()
    }
    ctx.restore()
  }

  const draw = ({ ctx, w, h, dt, pointer, reduced }: Frame) => {
    ctx.clearRect(0, 0, w, h)
    const floor = TOP
    const rim = floor - JH
    const real = Math.max(dt, 0.005)
    const { list } = s
    const n = clamp(Math.round(count), 1, 8)
    if (list.length !== n || (s.w !== w && !choice)) {
      list.length = 0
      const from = JX + JW / 2 + R + 14
      const room = Math.max(1, w - SIDE - R - from)
      const row = Math.max(1, Math.min(n, Math.floor(room / (R * 2 + 3)) + 1, 5))
      for (let i = 0; i < n; i++) {
        // a row on the ledge with the rest stacked on it, and one already in the jar
        const jar = i === n - 1 && n > 1
        const k = i % row
        list.push({ x: jar ? JX - 12 : from + k * (R * 2 + 3) + (i >= row ? R : 0), y: floor - R - Math.floor(i / row) * R * 1.8, vx: 0, vy: 0, a: i * 1.3, va: 0, in: jar, hop: -1, fx: 0, fy: 0, seed: i * 1.7 + 0.4 })
        if (jar) list[i].y = floor - R - 4
      }
    }
    s.w = w

    const pressed = pointer.down && !s.was
    s.was = pointer.down
    const hot = !choice && pointer.inside ? hit(pointer.x, pointer.y) : undefined
    if (pressed && hot) {
      s.held = hot
      s.gx = pointer.x - hot.x
      s.gy = pointer.y - hot.y
    }
    if (s.held && (!pointer.down || choice)) {
      s.held.vx = clamp(pointer.vx, -900, 900)
      s.held.vy = clamp(pointer.vy, -900, 600)
      s.held = null
    }
    const want = s.held ? 'grabbing' : hot ? 'grab' : ''
    if (want !== s.cursor) document.documentElement.style.cursor = s.cursor = want

    /* the choice has been made: act it out */
    if (choice) {
      const before = s.t
      s.t += real
      const at = (t: number) => before < t && s.t >= t
      if (choice === 'reject') {
        list
          .filter((b) => !b.in && b.hop < 0)
          .forEach((b, i) => {
            if (s.t < i * 0.12) return
            b.hop = 0
            b.fx = b.x
            b.fy = b.y
          })
        s.lid = clamp((s.t - 1.1) / 0.36, 0, 1)
        if (at(1.46)) s.knock = 1
      } else {
        s.snack ??= list.find((b) => !b.in) ?? list[list.length - 1]
        const b = s.snack
        b.x = lerp(b.x, w / 2 + (w > 420 ? 30 : 0), 1 - Math.exp(-9 * real))
        b.y = lerp(b.y, floor - 92, 1 - Math.exp(-9 * real))
        b.a = lerp(b.a, 0, 0.1)
        // three bites, and the last bit goes down whole
        ;[0.55, 0.9, 1.25, 1.55].forEach((t, i) => {
          if (!at(t)) return
          s.bites = i + 1
          for (let k = 0; k < 18; k++) s.crumbs.push({ x: b.x + rand(-14, 22), y: b.y + rand(-18, 14), vx: rand(-220, 220), vy: rand(-280, 50), r: rand(1.2, 4.4) })
        })
      }
      if (reduced) {
        s.lid = 1
        s.bites = 4
        s.crumbs = []
        for (const b of list) if (choice === 'reject') b.in = true
      }
    }

    let most = 0
    const steps = 3
    const q = real / steps
    const half = JW / 2 - 5 - R
    for (let n = 0; n < steps && !reduced; n++) {
      for (const b of list) {
        if (b === s.snack) continue
        if (b.hop >= 0) {
          b.hop = Math.min(1, b.hop + q * 2.4)
          const u = b.hop
          b.x = lerp(b.fx, JX, u)
          b.y = lerp(b.fy, rim + 6, u) - Math.sin(u * Math.PI) * 58
          b.a -= q * 9
          if (u >= 1) {
            b.hop = -1
            b.in = true
            b.vx = rand(-60, 60)
            b.vy = 120
          }
          most = 100
          continue
        }
        const was = b.y
        if (b === s.held) {
          b.vx = (pointer.x - s.gx - b.x) * 22
          b.vy = (pointer.y - s.gy - b.y) * 22
          most = 100
        } else {
          b.vy += 1500 * q
          b.va *= 1 - 2.5 * q
        }
        b.x += clamp(b.vx * q, -R * 0.7, R * 0.7)
        b.y += clamp(b.vy * q, -R * 0.7, R * 0.7)
        b.a += b.va * q
        // the jar: over the rim and in, over the rim and out, or off its sides
        const dx = b.x - JX
        if (b.in && b.y < rim - 4) b.in = false
        else if (!b.in && b.y > rim - 4 && Math.abs(dx) < JW / 2 + R) {
          if (was <= rim - 4 && Math.abs(dx) < half + R * 0.8) b.in = true
          else {
            const dir = Math.sign(dx) || 1
            b.x = JX + dir * (JW / 2 + R)
            if (b.vx * dir < 0) b.vx *= -0.35
          }
        }
        if (b.in && Math.abs(b.x - JX) > half) {
          b.x = JX + Math.sign(b.x - JX) * half
          b.vx *= -0.3
        }
        const low = floor - R - (b.in ? 4 : 0)
        if (b.y > low) {
          b.y = low
          b.vy = b.vy > 110 ? -b.vy * 0.32 : 0
          b.vx *= 1 - 4 * q
          b.va = b.vx / R
        }
        if (!b.in && (b.x < SIDE + R || b.x > w - SIDE - R)) {
          b.x = clamp(b.x, SIDE + R, w - SIDE - R)
          b.vx *= -0.4
        }
        b.y = Math.max(R, b.y)
      }
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const p = list[i]
          const o = list[j]
          if (p.in !== o.in || p.hop >= 0 || o.hop >= 0 || p === s.snack || o === s.snack) continue
          const dx = o.x - p.x
          const dy = o.y - p.y
          const d = Math.hypot(dx, dy) || 1
          const lap = R * 1.96 - d
          if (lap <= 0) continue
          const nx = dx / d
          const ny = dy / d
          const mine = p === s.held ? 0 : o === s.held ? 1 : 0.5
          p.x -= nx * lap * mine
          p.y -= ny * lap * mine
          o.x += nx * lap * (1 - mine)
          o.y += ny * lap * (1 - mine)
          const into = (p.vx - o.vx) * nx + (p.vy - o.vy) * ny
          if (into <= 0) continue
          p.vx -= nx * into * mine
          p.vy -= ny * into * mine
          o.vx += nx * into * (1 - mine)
          o.vy += ny * into * (1 - mine)
        }
      }
    }
    for (const b of list) most = Math.max(most, Math.hypot(b.vx, b.vy) - 32)
    s.crumbs = s.crumbs.filter((c) => {
      c.vy += 900 * real
      c.x += c.vx * real
      c.y += c.vy * real
      if (c.y > floor - c.r && c.vy > 0 && c.x > SIDE && c.x < w - SIDE) {
        c.y = floor - c.r
        c.vy *= -0.3
        c.vx *= 0.8
      }
      return c.y < h
    })
    s.knock *= Math.exp(-5 * real)

    const place = (b: Biscuit, scale = 1, bites = 0) => {
      ctx.save()
      ctx.translate(b.x, b.y)
      ctx.rotate(b.a)
      ctx.scale(scale, scale)
      biscuit(ctx, b.seed, bites)
      ctx.restore()
    }

    /* the jar, back to front */
    const lean = Math.sin(s.t * 40) * s.knock * 0.03
    ctx.save()
    ctx.translate(JX, floor)
    ctx.rotate(lean)
    ctx.translate(-JX, -floor)
    const glass = () => {
      ctx.beginPath()
      ctx.roundRect(JX - JW / 2, rim + 8, JW, JH - 8, [20, 20, 13, 13])
    }
    glass()
    ctx.fillStyle = 'rgba(170,205,240,.16)'
    ctx.fill()
    if (reduced && choice === 'reject') list.forEach((b, i) => ((b.x = JX + ((i % 2) * 2 - 1) * 20), (b.y = floor - R - 4 - Math.floor(i / 2) * R * 1.4)))
    for (const b of list) if (b.in && b !== s.snack && b !== s.held) place(b)
    glass()
    const g = ctx.createLinearGradient(JX - JW / 2, 0, JX + JW / 2, 0)
    g.addColorStop(0, 'rgba(255,255,255,.42)')
    g.addColorStop(0.1, 'rgba(255,255,255,.03)')
    g.addColorStop(1, 'rgba(255,255,255,.3)')
    ctx.fillStyle = g
    ctx.fill()
    ctx.strokeStyle = 'rgba(200,222,248,.8)'
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.fillStyle = 'rgba(255,255,255,.5)'
    ctx.beginPath()
    ctx.roundRect(JX - JW / 2 + 9, rim + 28, 5, 46, 3)
    ctx.fill()
    // neck
    ctx.fillStyle = 'rgba(205,225,248,.32)'
    ctx.beginPath()
    ctx.roundRect(JX - JW * 0.42, rim - 2, JW * 0.84, 12, 5)
    ctx.fill()
    ctx.stroke()
    ctx.restore()

    /* the lid leans on the jar until it is needed */
    const u = s.lid
    ctx.save()
    ctx.translate(lerp(JX - JW / 2 - 17, JX, u), lerp(floor - 47, rim - 1, u * u * u) - Math.sin(u * Math.PI) * 86)
    ctx.rotate(lerp(-1.27, 0, Math.min(1, u * 1.25)) + lean)
    ctx.fillStyle = lidColor
    ctx.beginPath()
    ctx.roundRect(-JW * 0.46, -13, JW * 0.92, 15, [7, 7, 3, 3])
    ctx.ellipse(0, -18, 11, 8, 0, 0, TAU)
    ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,.4)'
    ctx.fillRect(-JW * 0.42, -11, JW * 0.84, 3)
    ctx.restore()

    for (const b of list) if ((!b.in || b === s.held) && b !== s.snack) place(b)
    if (s.snack && s.bites < 4) place(s.snack, clamp(1 + s.t * 2.6, 1, 2.2), s.bites)
    ctx.fillStyle = biscuitColor
    for (const c of s.crumbs) {
      ctx.beginPath()
      ctx.arc(c.x, c.y, c.r, 0, TAU)
      ctx.fill()
    }
    if (choice) return reduced ? false : s.t < LAST + 0.5
    if (reduced) return false
    s.calm = most > 0 || s.crumbs.length ? 0 : s.calm + real
    return s.calm < 0.3
  }

  const { ref, wake } = useAnticCanvas(draw, enabled && !gone)

  /** The answer is recorded first. The show comes after, and is the same length either way. */
  const choose = (next: 'accept' | 'reject') => {
    if (choice) return
    setChoice(next)
    onChoice?.(next)
    wake()
  }
  useEffect(() => {
    if (!choice) return
    let leave: Animation | undefined
    const done = () => {
      setGone(true)
      onClosedRef.current?.()
    }
    const id = window.setTimeout(() => {
      leave = card.current?.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(46px)', opacity: 0 }], { duration: 280, easing: 'ease-in', fill: 'forwards' })
      if (leave) leave.finished.then(done, () => {})
      else done()
    }, enabled ? LAST * 1000 : 0)
    return () => {
      clearTimeout(id)
      leave?.cancel()
    }
  }, [choice])

  useEffect(() => {
    if (!enabled || gone) return
    const guard = (e: MouseEvent | TouchEvent) => {
      if (isCovered(e, ref.current)) return
      const p = 'touches' in e ? e.touches[0] : e
      const r = ref.current?.getBoundingClientRect()
      if (r && !choice && hit(p.clientX - r.left, p.clientY - r.top)) e.preventDefault()
    }
    window.addEventListener('mousedown', guard)
    window.addEventListener('touchstart', guard, { passive: false })
    return () => {
      window.removeEventListener('mousedown', guard)
      window.removeEventListener('touchstart', guard)
      if (s.cursor) document.documentElement.style.cursor = s.cursor = ''
    }
  }, [enabled, gone, choice])

  if (gone) return null
  // one style for both, on purpose
  const button: CSSProperties = {
    flex: '1 1 0',
    minWidth: 0,
    font: '700 15px/1.2 system-ui,sans-serif',
    padding: '12px 10px',
    border: 0,
    borderRadius: 10,
    cursor: 'pointer',
    background: buttonColor,
    color: buttonTextColor,
  }
  return (
    <div ref={card} className={className} style={style}>
      <AnticHost canvasRef={ref} bleed={[TOP, SIDE, 0, SIDE]}>
        <section aria-label="Cookie choice" style={{ padding: '18px 20px', borderRadius: 14, background: '#fffaf0', color: '#2d2620', boxShadow: '0 14px 34px #0007' }}>
          {children ?? (
            <>
              <div style={{ font: '800 18px/1.3 system-ui,sans-serif' }}>{title}</div>
              <p style={{ margin: '5px 0 0', font: '15px/1.45 system-ui,sans-serif', color: '#5d5347' }}>{text}</p>
            </>
          )}
          <div style={{ display: 'flex', gap: 12, marginTop: 14 }}>
            <button type="button" onClick={() => choose('reject')} aria-disabled={!!choice} style={button}>
              {rejectLabel}
            </button>
            <button type="button" onClick={() => choose('accept')} aria-disabled={!!choice} style={button}>
              {acceptLabel}
            </button>
          </div>
        </section>
      </AnticHost>
    </div>
  )
}
