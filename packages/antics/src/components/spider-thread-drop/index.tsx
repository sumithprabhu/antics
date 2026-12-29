import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, TAU, clamp, lerp, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'

export interface SpiderThreadDropProps extends AnticProps {
  /** The bar the spider hangs from. */
  children: ReactNode
  /** Where along the bar, 0 to 1. Default 0.5. */
  position?: number
  /** Usual thread length in px. Default 110. */
  length?: number
  /** Spider size, 1 is normal. */
  size?: number
  /** Body colour. */
  color?: string
  /** Colour of the marks on its back. */
  accent?: string
  /** Stretchiness of the thread, 0 stiff to 1 bungee. Default 0.6. */
  stretch?: number
  /** Room below the bar in px; its floor. Default 240. */
  room?: number
  /** Called when the thread is pulled until it snaps. */
  onSnap?: () => void
  className?: string
  style?: CSSProperties
}

const SIDE = 60
const ABOVE = 10
const HANG = 0
const FLEE = 1 // racing up the thread
const LOOSE = 2 // thread snapped: in your hand or falling
const FLOOR = 3 // dusting itself off
const CLIMB = 4 // hauling itself up a new thread
const { sin, cos, min, max, hypot, abs, sqrt } = Math

/**
 * A spider hangs from your bar on an elastic thread. Grab it and pull: it
 * swings, bounces and springs back. Pull too far and the thread snaps, and it
 * has to spin a new one. Poke it and it scurries up out of
 * reach.
 */
export function SpiderThreadDrop({
  children,
  position = 0.5,
  length = 110,
  size = 1,
  color = '#6a5590',
  accent = '#ff9a3c',
  stretch = 0.6,
  room = 240,
  onSnap,
  className,
  style,
  ...schedule
}: SpiderThreadDropProps) {
  const enabled = useEnabled(schedule)
  const s = useRef({
    x: -1,
    y: 0,
    vx: 0,
    vy: 0,
    /** Current rest length of the thread. */
    len: 0,
    mode: HANG,
    wait: 0,
    held: false,
    /** Extra thread let out by scrolling. */
    extra: 0,
    /** Shock at being grabbed, 0..1. */
    fear: 0,
    walk: 0,
    tilt: 0,
    /** Broken thread end, springing back up. */
    stub: 0,
    /** How far this grab has travelled. */
    moved: 0,
    qx: 0,
    qy: 0,
    cursor: '',
  }).current
  const R = 17 * size
  const over = (x: number, y: number) => hypot(x - s.x, y - s.y) < R * 1.9

  const draw = ({ ctx, w, h, dt, t, pointer, reduced }: Frame) => {
    const ax = SIDE + (w - SIDE * 2) * clamp(position, 0, 1)
    const ay = h - room
    const floor = h - R * 1.6
    const usual = clamp(length, 20, room - R * 3)
    if (s.x < 0) {
      s.x = ax
      s.y = ay + 10
      s.len = reduced ? usual : 10
    }
    const { x: px, y: py } = pointer
    if (s.held) s.moved += hypot(px - s.qx, py - s.qy)
    s.qx = px
    s.qy = py

    const hot = s.held || (pointer.inside && over(px, py))
    const want = s.held ? 'grabbing' : hot ? 'grab' : ''
    if (want !== s.cursor) document.documentElement.style.cursor = s.cursor = want

    const goal = clamp(usual + s.extra, 20, room - R * 2.4)
    const dist = hypot(s.x - ax, s.y - ay)
    s.extra *= Math.exp(-0.5 * dt)
    s.stub = max(0, s.stub - dt * 2.5)
    s.fear += ((s.held || s.mode === FLEE || s.mode === LOOSE ? 1 : 0) - s.fear) * min(1, dt * 9)

    if (s.held && !pointer.down) {
      s.held = false
      s.vx = clamp(pointer.vx, -900, 900)
      s.vy = clamp(pointer.vy, -900, 900)
      if (s.moved < 6 && s.mode === HANG) {
        // a poke: eek, up it goes
        s.mode = FLEE
        s.wait = 1.3
      }
    }
    if (reduced) {
      s.mode = HANG
      s.vx = s.vy = 0
      if (!s.held) {
        s.x = ax
        s.y = ay + usual
      }
    }

    if (s.held) {
      const k = 1 - Math.exp(-30 * dt)
      const ox = s.x
      const oy = s.y
      s.x += (clamp(px, R, w - R) - s.x) * (reduced ? 1 : k)
      s.y += (clamp(py, ay + R, floor) - s.y) * (reduced ? 1 : k)
      if (dt) {
        s.vx = lerp(s.vx, (s.x - ox) / dt, 0.3)
        s.vy = lerp(s.vy, (s.y - oy) / dt, 0.3)
      }
      if (s.mode === HANG) s.len += (min(goal, max(30, dist)) - s.len) * min(1, dt * 2)
      if (s.mode === HANG && dist > usual + 95 + stretch * 40 && !reduced) {
        s.mode = LOOSE
        s.stub = 1
        onSnap?.()
      }
    } else if (s.mode === LOOSE) {
      s.vy += 1500 * dt
      s.x = clamp(s.x + s.vx * dt, R, w - R)
      s.y += s.vy * dt
      if (s.y >= floor) {
        s.y = floor
        s.vx *= 0.5
        s.vy *= -0.35
        if (abs(s.vy) < 90) {
          s.vy = s.vx = 0
          s.mode = FLOOR
          s.wait = 0.9
        }
      }
    } else if (s.mode === FLOOR) {
      s.wait -= dt
      // trot along until it is under its spot, then up
      const d = ax - s.x
      const step = clamp(d, -170 * dt, 170 * dt)
      if (s.wait < 0.3) s.x += step
      if (s.wait < 0 && abs(d) < 3) {
        s.mode = CLIMB
        s.len = s.y - ay
        s.vx = s.vy = 0
      }
    } else if (dt) {
      /* on the thread */
      if (s.mode === FLEE) {
        s.len += (R * 0.6 - s.len) * min(1, dt * 9)
        s.wait -= dt
        const close = pointer.inside && hypot(px - ax, py - ay) < 90
        if (s.wait < 0 && !close) s.mode = HANG
      } else if (s.mode === CLIMB) {
        s.len -= 150 * dt
        if (s.len <= usual) s.mode = HANG
      } else s.len += clamp(goal - s.len, -130 * dt, 170 * dt)
      const n = max(1, Math.ceil(dt / 0.006))
      const q = dt / n
      const k = 340 - 250 * clamp(stretch, 0, 1)
      for (let i = 0; i < n; i++) {
        const dx = s.x - ax
        const dy = s.y - ay
        const d = hypot(dx, dy) || 1
        // the thread only pulls; slack does nothing
        const pull = max(0, d - s.len) * k
        const along = (s.vx * dx + s.vy * dy) / d
        const damp = d > s.len ? along * 5 : 0
        s.vx += (-(dx / d) * (pull + damp) - s.vx * 0.9) * q
        s.vy += (900 - (dy / d) * (pull + damp) - s.vy * 0.5) * q
        s.x += s.vx * q
        s.y += s.vy * q
      }
      s.x = clamp(s.x, R, w - R)
      if (s.y > floor) {
        s.y = floor
        s.vy *= -0.4
      }
      // never up behind the bar
      if (s.y < ay + R * 0.9) {
        s.y = ay + R * 0.9
        s.vy = max(0, s.vy)
      }
    }

    const climbing = s.mode === FLEE || s.mode === CLIMB || (s.mode === FLOOR && s.wait < 0.3)
    if (climbing || s.held) s.walk += dt * (s.held ? 16 : 26)
    const line = s.mode !== LOOSE && s.mode !== FLOOR
    const aim = line && dist > 20 ? Math.atan2(ax - s.x, s.y - ay) * 0.8 : clamp(-s.vx * 0.001, -0.6, 0.6)
    s.tilt += (aim - s.tilt) * min(1, dt * 14)

    /* drawing */
    ctx.clearRect(0, 0, w, h)
    ctx.lineCap = ctx.lineJoin = 'round'
    const back = { x: s.x + sin(s.tilt) * R * 1.05, y: s.y - cos(s.tilt) * R * 1.05 }
    const silk = (path: () => void) => {
      ctx.beginPath()
      path()
      ctx.strokeStyle = 'rgba(120,130,160,.35)'
      ctx.lineWidth = 3
      ctx.stroke()
      ctx.strokeStyle = '#e9eef8'
      ctx.lineWidth = 1.2
      ctx.stroke()
    }
    if (line) {
      // slack thread bows out to the side
      const slack = clamp((s.len - dist) * 0.6, 0, 50)
      silk(() => {
        ctx.moveTo(ax, ay - 1)
        ctx.quadraticCurveTo((ax + back.x) / 2 + slack, (ay + back.y) / 2 + slack * 0.7, back.x, back.y)
      })
    } else if (s.stub > 0) {
      const L = usual * s.stub * s.stub
      silk(() => {
        ctx.moveTo(ax, ay - 1)
        for (let i = 1; i < 12; i++) ctx.lineTo(ax + sin(i * 1.3 + t * 30) * (1 - s.stub) * 14, ay + (L * i) / 11)
      })
    }

    ctx.save()
    ctx.translate(s.x, s.y)
    ctx.rotate(s.tilt)
    ctx.scale(size, size)
    const stand = s.mode === FLOOR ? 1 : 0
    legs(ctx, color, s.walk, s.fear, stand, clamp(s.vy / 500, -1, 1))
    const lx = pointer.inside ? px - s.x : 0
    const ly = pointer.inside ? py - s.y : 40
    const ld = hypot(lx, ly) + 30
    body(ctx, color, accent, s.fear, lx / ld, ly / ld)
    ctx.restore()

    const calm = s.mode === HANG && !s.held && abs(s.len - goal) < 0.5 && abs(s.extra) < 0.5
    return !reduced && !(calm && hypot(s.vx, s.vy) < 3 && s.fear < 0.01 && !s.stub && abs(sqrt((s.x - ax) ** 2)) < 1)
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)

  useEffect(() => {
    if (!enabled) return
    let top = ref.current!.getBoundingClientRect().top
    const grab = (e: MouseEvent | TouchEvent) => {
      if ('button' in e && e.button) return
      const p = 'touches' in e ? e.touches[0] : e
      const r = ref.current?.getBoundingClientRect()
      if (!r) return
      if (!over(p.clientX - r.left, p.clientY - r.top)) return
      e.preventDefault()
      s.held = true
      s.moved = 0
      s.qx = p.clientX - r.left
      s.qy = p.clientY - r.top
      if (s.mode !== HANG) s.mode = s.mode === FLOOR ? LOOSE : HANG
      wake()
    }
    const scroll = () => {
      // scrolling down lets out thread, scrolling back reels it in; either way it bobs
      if (!ref.current) return
      const now = ref.current.getBoundingClientRect().top
      s.extra = clamp(s.extra + (top - now) * 0.5, -60, 90)
      s.vx += clamp((top - now) * 1.5, -120, 120)
      top = now
      wake()
    }
    window.addEventListener('mousedown', grab)
    window.addEventListener('touchstart', grab, { passive: false })
    window.addEventListener('scroll', scroll, { passive: true, capture: true })
    return () => {
      window.removeEventListener('mousedown', grab)
      window.removeEventListener('touchstart', grab)
      window.removeEventListener('scroll', scroll, true)
      if (s.cursor) document.documentElement.style.cursor = s.cursor = ''
      s.held = false
      s.x = -1
      s.mode = HANG
    }
  }, [enabled, size])

  return (
    <AnticHost canvasRef={ref} bleed={[ABOVE, SIDE, room, SIDE]} className={className} style={style}>
      {children}
    </AnticHost>
  )
}

/** Eight legs with proper knees: gathered up round the thread, or planted on the floor. */
function legs(ctx: CanvasRenderingContext2D, color: string, walk: number, fear: number, stand: number, fall: number) {
  for (const pass of [0, 1]) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const wave = sin(walk + i * 1.9 + side) * 4 + fear * sin(walk * 1.7 + i) * 3
        const a = -1.05 + i * 0.62
        const kx = side * (17 + 4 * sin(i * 1.05) + stand * 4)
        const ky = lerp(4 + a * 19, -6 + a * 3, stand) - fall * 7 + wave * 0.5
        const fx = side * lerp(15 + 9 * sin(i * 1.05 + 0.2), 22 + i * 5, stand)
        const fy = lerp(4 + a * 34 - (i < 2 ? 6 : -8), 26, stand) - fall * 15 + wave
        ctx.beginPath()
        ctx.moveTo(side * 6, 5 + a * 3)
        ctx.quadraticCurveTo(side * 12, ky, kx, ky)
        ctx.quadraticCurveTo(kx + side * 4, (ky + fy) / 2, fx, fy)
        ctx.strokeStyle = pass ? color : 'rgba(10,6,24,.75)'
        ctx.lineWidth = pass ? 3 : 5
        ctx.stroke()
      }
    }
  }
}

/** Round striped back on top, big-eyed head below. */
function body(ctx: CanvasRenderingContext2D, color: string, accent: string, fear: number, lx: number, ly: number) {
  const ball = (x: number, y: number, r: number) => {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, TAU)
    ctx.fillStyle = color
    ctx.fill()
    const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.5, r * 0.1, x, y, r * 1.05)
    g.addColorStop(0, 'rgba(255,255,255,.42)')
    g.addColorStop(0.4, 'rgba(255,255,255,0)')
    g.addColorStop(1, 'rgba(10,0,30,.55)')
    ctx.fillStyle = g
    ctx.fill()
  }
  ball(0, -5, 14.5)
  ctx.save()
  ctx.beginPath()
  ctx.arc(0, -5, 14, 0, TAU)
  ctx.clip()
  ctx.strokeStyle = accent
  ctx.lineWidth = 2.6
  ctx.beginPath()
  for (let i = 0; i < 3; i++) {
    ctx.moveTo(-15, -15 + i * 6)
    ctx.quadraticCurveTo(0, -9 + i * 6, 15, -15 + i * 6)
  }
  ctx.stroke()
  ctx.restore()
  ball(0, 9, 10.5)
  for (const [x, y, r] of [
    [-4.6, 9, 4.4],
    [4.6, 9, 4.4],
    [-8, 3.4, 1.7],
    [8, 3.4, 1.7],
  ]) {
    const big = r > 2 ? r + fear * 1.1 : r
    ctx.beginPath()
    ctx.arc(x, y, big, 0, TAU)
    ctx.fillStyle = '#fff'
    ctx.fill()
    ctx.beginPath()
    ctx.arc(x + lx * big * 0.45, y + ly * big * 0.45, big * (0.6 - fear * 0.22), 0, TAU)
    ctx.fillStyle = '#17101f'
    ctx.fill()
  }
  // a smile that turns into an O
  ctx.beginPath()
  if (fear > 0.4) ctx.ellipse(0, 16.2, 1.6, 2.1, 0, 0, TAU)
  else ctx.arc(0, 14.4, 2.6, 0.3, 2.84)
  ctx.strokeStyle = '#17101f'
  ctx.lineWidth = 1.3
  ctx.stroke()
}
