import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, TAU, clamp, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'

export interface FrozenPondSkaterProps extends AnticProps {
  /** Optional content printed on the ice, such as an empty-state message. Keep its background clear. */
  children?: ReactNode
  /** Height of the pond in px when it has no taller content. Default 260. */
  height?: number
  /** Ice colour. */
  iceColor?: string
  /** Coat colour. */
  coatColor?: string
  /** Scarf and hat colour. */
  scarfColor?: string
  /** Skater size, 1 is normal. */
  size?: number
  /** How slippery the ice is, 0 grippy to 1 very slippery. Default 0.6. */
  slip?: number
  /** How much of the line stays on the ice, in dots. Older lines get snowed over. Default 900. */
  trail?: number
  /** Called when a jump lands. */
  onJump?: () => void
  className?: string
  style?: CSSProperties
}

interface Chip {
  x: number
  y: number
  vx: number
  vy: number
  z: number
  vz: number
  life: number
}

const BANK = 18 // snow bank round the pond, inside the element
const { sin, cos, min, max, hypot, abs, PI } = Math

/**
 * An empty space frozen into a pond. A little skater glides after your
 * cursor, carving every curve into the ice, and stops with a spray of snow.
 * Click for a spinning jump.
 */
export function FrozenPondSkater({
  children,
  height = 260,
  iceColor = '#a9d3ec',
  coatColor = '#e4475b',
  scarfColor = '#ffd166',
  size = 1,
  slip = 0.6,
  trail = 900,
  onJump,
  className,
  style,
  ...schedule
}: FrozenPondSkaterProps) {
  const enabled = useEnabled(schedule)
  const s = useRef({
    x: -1,
    y: 0,
    vx: 0,
    vy: 0,
    dir: 1,
    lean: 0,
    /** Jump: seconds in the air, or -1. */
    air: -1,
    z: 0,
    /** Carved points: x, y, and 0 where the blade left the ice. */
    cut: [] as number[],
    chips: [] as Chip[],
    /** Star-shaped landing marks. */
    marks: [] as { x: number; y: number }[],
    swing: 0,
    /** Shows off by itself until you arrive. */
    solo: 0,
    w: 0,
    h: 0,
  }).current

  /** How far out a point is: 1 on the shore. */
  const shore = (x: number, y: number) => (abs((x - s.w / 2) / (s.w / 2 - BANK - 12)) ** 3.2 + abs((y - s.h / 2) / (s.h / 2 - BANK - 8)) ** 3.2) ** (1 / 3.2)
  const outline = (ctx: CanvasRenderingContext2D, inset: number, lump: number) => {
    ctx.beginPath()
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * TAU
      const c = cos(a)
      const q = sin(a)
      const r = (abs(c) ** 3.2 + abs(q) ** 3.2) ** (-1 / 3.2)
      const b = inset + lump * (sin(a * 5 + 1) + sin(a * 11) * 0.6)
      ctx.lineTo(s.w / 2 + c * r * (s.w / 2 - b), s.h / 2 + q * r * (s.h / 2 - b))
    }
    ctx.closePath()
  }

  const draw = ({ ctx, w, h, dt, t, pointer, reduced }: Frame) => {
    if (s.w !== w || s.h !== h) {
      // a new size: keep the lines, but keep the skater on the ice
      s.w = w
      s.h = h
      if (s.x < 0) {
        s.x = w * 0.22
        s.y = h * 0.6
      }
    }
    const { cut, chips } = s
    const spray = (n: number, vx: number, vy: number) => {
      for (let i = 0; i < n && chips.length < 160; i++) chips.push({ x: s.x, y: s.y, vx: vx * rand(0.2, 1) + rand(-60, 60), vy: vy * rand(0.2, 1) + rand(-30, 30), z: 0, vz: rand(40, 190), life: rand(0.3, 0.8) })
    }

    /* where to go: your cursor, or a figure of eight until you come */
    const here = pointer.inside && shore(pointer.x, pointer.y) < 1.15
    if (here) s.solo = 99
    let tx = s.x
    let ty = s.y
    if (here) {
      tx = pointer.x
      ty = pointer.y
    } else if (s.solo < 7) {
      s.solo += dt
      const a = s.solo * 1.75 + PI
      tx = w / 2 + cos(a) * w * 0.33
      ty = h * 0.54 + sin(a * 2) * h * 0.23
    }
    const dx = tx - s.x
    const dy = ty - s.y
    const far = hypot(dx, dy)
    if (reduced) {
      if (here && pointer.down) {
        s.x = tx
        s.y = ty
      }
    } else {
      const grip = 6.5 - 4.6 * clamp(slip, 0, 1)
      const was = hypot(s.vx, s.vy)
      if (s.air < 0) {
        const want = far < 6 ? 0 : min(620, far * 4.2)
        s.vx += ((dx / (far || 1)) * want - s.vx) * min(1, grip * dt)
        s.vy += ((dy / (far || 1)) * want * 0.9 - s.vy) * min(1, grip * dt)
      }
      s.x += s.vx * dt
      s.y += s.vy * dt
      const out = shore(s.x, s.y)
      if (out > 1) {
        // bumps the bank and slides along it
        s.x = w / 2 + (s.x - w / 2) / out
        s.y = h / 2 + (s.y - h / 2) / out
        s.vx *= 0.9
        s.vy *= 0.9
        if (was > 160) spray(2, -s.vx * 0.4, -s.vy * 0.4)
      }
      // a hard turn or stop throws up snow
      const turn = abs(was - hypot(s.vx, s.vy))
      if (s.air < 0 && (turn > 9 || (s.vx * dx < 0 && was > 210))) spray(2, s.vx * 0.7, s.vy * 0.7)
    }
    const speed = hypot(s.vx, s.vy)
    if (s.air >= 0) {
      s.air += dt
      s.z = max(0, sin((s.air / 0.72) * PI)) * 54 * size
      if (s.air > 0.72) {
        s.air = -1
        s.z = 0
        spray(22, 0, 0)
        s.marks.push({ x: s.x, y: s.y })
        if (s.marks.length > 14) s.marks.shift()
        onJump?.()
      }
    }

    /* carve */
    const n = cut.length
    const step = n ? hypot(s.x - cut[n - 3], s.y - cut[n - 2]) : 9
    if (step > 3.5) cut.push(s.x, s.y, s.air >= 0 || !n ? 0 : 1)
    const keep = max(20, Math.round(trail)) * 3
    if (cut.length > keep) cut.splice(0, cut.length - keep)

    /* the pond: bank, ice, sheen */
    ctx.clearRect(0, 0, w, h)
    outline(ctx, 4, 2)
    ctx.fillStyle = '#c9d8ea'
    ctx.fill()
    ctx.save()
    ctx.translate(0, -3)
    outline(ctx, 5, 2)
    ctx.fillStyle = '#f8fbff'
    ctx.fill()
    ctx.restore()
    ctx.save()
    outline(ctx, BANK, 1.8)
    ctx.fillStyle = iceColor
    ctx.fill()
    ctx.clip()
    const g = ctx.createLinearGradient(0, 0, w * 0.7, h)
    g.addColorStop(0, 'rgba(255,255,255,.55)')
    g.addColorStop(0.45, 'rgba(255,255,255,.05)')
    g.addColorStop(1, 'rgba(20,70,130,.45)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = 'rgba(255,255,255,.16)'
    for (const [at, wide] of [
      [0.12, 34],
      [0.22, 12],
      [0.63, 52],
      [0.78, 16],
    ]) {
      ctx.beginPath()
      ctx.moveTo(w * at + h * 0.4, 0)
      ctx.lineTo(w * at + h * 0.4 + wide, 0)
      ctx.lineTo(w * at + wide, h)
      ctx.lineTo(w * at, h)
      ctx.fill()
    }
    // the bank's shadow on the ice
    outline(ctx, BANK - 2, 1.8)
    ctx.strokeStyle = 'rgba(30,70,120,.35)'
    ctx.lineWidth = 9
    ctx.stroke()

    /* grooves: a white cut with a dark lip; the oldest fade under snow */
    ctx.lineCap = ctx.lineJoin = 'round'
    const chunk = 90
    for (let i = 0; i < cut.length; i += chunk) {
      const fresh = clamp((i + chunk + keep - cut.length) / (keep * 0.3), 0.08, 1)
      for (const [off, tint, width, alpha] of [
        [1.3, '#2f6b9c', 1.8, 0.45],
        [0, '#ffffff', 2, 0.95],
      ] as const) {
        ctx.beginPath()
        for (let k = i; k <= i + chunk && k < cut.length; k += 3) {
          if (k > i && cut[k + 2]) ctx.lineTo(cut[k], cut[k + 1] + off)
          else ctx.moveTo(cut[k], cut[k + 1] + off)
        }
        ctx.strokeStyle = tint
        ctx.lineWidth = width
        ctx.globalAlpha = alpha * fresh
        ctx.stroke()
      }
    }
    ctx.globalAlpha = 0.85
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 1.2
    ctx.beginPath()
    for (const m of s.marks) {
      for (let k = 0; k < 7; k++) {
        const a = k * 0.9 + m.x
        const r = 9 + 7 * abs(sin(k * 3 + m.y))
        ctx.moveTo(m.x + cos(a) * 2, m.y + sin(a) * 1.4)
        ctx.lineTo(m.x + cos(a) * r, m.y + sin(a) * r * 0.6)
      }
    }
    ctx.stroke()
    ctx.globalAlpha = 1
    ctx.restore()

    /* skater */
    s.swing += dt * (3 + speed * 0.018)
    if (abs(s.vx) > 14) s.dir = Math.sign(s.vx)
    s.lean += (clamp(s.vx * 0.0011, -0.42, 0.42) - s.lean) * min(1, dt * 7)
    ctx.fillStyle = 'rgba(20,50,90,.32)'
    ctx.beginPath()
    ctx.ellipse(s.x, s.y + 1, (12 - s.z * 0.07) * size, (4 - s.z * 0.025) * size, 0, 0, TAU)
    ctx.fill()
    for (let i = chips.length - 1; i >= 0; i--) {
      const c = chips[i]
      c.life -= dt
      c.x += c.vx * dt
      c.y += c.vy * dt
      c.vz -= 620 * dt
      c.z = max(0, c.z + c.vz * dt)
      if (c.life <= 0) {
        chips.splice(i, 1)
        continue
      }
      ctx.globalAlpha = min(1, c.life * 4)
      ctx.fillStyle = '#fff'
      ctx.beginPath()
      ctx.arc(c.x, c.y - c.z, 1.7, 0, TAU)
      ctx.fill()
    }
    ctx.globalAlpha = 1
    ctx.save()
    ctx.translate(s.x, s.y - s.z)
    ctx.scale(size * 1.25, size * 1.25)
    ctx.rotate(s.lean)
    const spin = s.air >= 0 ? cos(s.air * 26) : s.dir
    ctx.scale(abs(spin) < 0.15 ? 0.15 : spin, 1)
    figure(ctx, coatColor, scarfColor, s.air >= 0 ? 1 : 0, clamp(speed / 330, 0, 1), sin(s.swing), t)
    ctx.restore()

    return !reduced && (speed > 2 || s.air >= 0 || chips.length > 0 || (here && far > 8) || s.solo < 7)
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)

  useEffect(() => {
    if (!enabled) return
    const press = (e: MouseEvent) => {
      if (e.button) return
      if ((e.target as Element).closest('a,button,input,textarea')) return
      const r = ref.current?.getBoundingClientRect()
      if (!r) return
      if (shore(e.clientX - r.left, e.clientY - r.top) > 1.05 || s.air >= 0) return
      e.preventDefault()
      s.air = 0
      wake()
    }
    window.addEventListener('mousedown', press)
    return () => {
      window.removeEventListener('mousedown', press)
      s.x = -1
      s.air = -1
      s.w = s.vx = s.vy = s.z = s.solo = s.cut.length = s.chips.length = s.marks.length = 0
    }
  }, [enabled])

  return (
    <AnticHost
      canvasRef={ref}
      behind
      className={className}
      style={{ isolation: 'isolate', width: '100%', minHeight: height, display: 'grid', placeItems: 'center', touchAction: 'pan-y', ...style }}
    >
      {children}
    </AnticHost>
  )
}

/** The skater, facing right, blades on 0,0. `up` is 1 in a jump, `fast` sends the free leg out behind. */
function figure(ctx: CanvasRenderingContext2D, coat: string, scarf: string, up: number, fast: number, swing: number, t: number) {
  const line = (tint: string, width: number, ...p: number[]) => {
    ctx.beginPath()
    ctx.moveTo(p[0], p[1])
    if (p.length > 4) ctx.quadraticCurveTo(p[2], p[3], p[4], p[5])
    else ctx.lineTo(p[2], p[3])
    ctx.strokeStyle = tint
    ctx.lineWidth = width
    ctx.stroke()
  }
  ctx.lineCap = 'round'
  const ink = '#2c3350'
  /* free leg: tucked in a jump, stretched back at speed */
  const kick = up ? 0.25 : fast * (0.65 + 0.35 * swing)
  const bx = -3 - kick * 15
  const by = -3 - kick * 11
  line(ink, 4, -1, -15, -3 - kick * 5, -9, bx, by)
  line('#f4f6fb', 4.4, bx, by, bx - 0.5, by + 0.6)
  line('#8fa0b8', 1.4, bx - 5, by + 3, bx + 4, by + 4)
  /* standing leg and blade */
  line(ink, 4.4, 1, -15, 3, -9, 1, -4)
  line('#f4f6fb', 4.8, 1, -4, 2.5, -3)
  line('#8fa0b8', 1.5, -4, 0, 6.5, 0)
  /* scarf tails fly behind */
  const wave = sin(t * 13) * 2.4 * fast
  line(scarf, 3.4, -1, -28, -8, -29 + wave, -8 - 8 * fast, -24 - 4 * fast - wave)
  /* coat with a flared skirt, shaded */
  const body = new Path2D('M-4.5-28H4.5C6-22 7-17 9-12-1-9-4-10-9-12-7-17-6-22-4.5-28z')
  ctx.fillStyle = coat
  ctx.fill(body)
  const g = ctx.createLinearGradient(-8, 0, 9, 0)
  g.addColorStop(0, 'rgba(20,0,40,.4)')
  g.addColorStop(0.6, 'rgba(255,255,255,.18)')
  ctx.fillStyle = g
  ctx.fill(body)
  /* arms: out for balance, or pulled in to spin */
  const reach = up ? 3 : 12
  const lift = up ? -21 : -25 - 2 * swing
  line(coat, 3.8, -2, -25, -reach, lift)
  line(coat, 3.8, 2, -25, reach, lift - 1)
  line(scarf, 3.8, -reach, lift, -reach - 1.2, lift)
  line(scarf, 3.8, reach, lift - 1, reach + 1.2, lift - 1)
  line(scarf, 4.6, -3, -28.5, 3.4, -28.5)
  /* head, cheeks, bobble hat */
  const dot = (x: number, y: number, r: number, tint: string) => {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, TAU)
    ctx.fillStyle = tint
    ctx.fill()
  }
  dot(0.5, -34.5, 5.6, '#ffd9bd')
  dot(3.4, -34.6, 0.9, ink)
  dot(2.6, -32.4, 1.3, 'rgba(255,90,90,.45)')
  ctx.fillStyle = scarf
  ctx.fill(new Path2D('M-5.4-35C-6-43 6.5-44 6.3-36.5z'))
  line('#fff', 2.6, -5, -35.6, 6, -37)
  dot(-0.5, -42.5, 2.4, '#fff')
}
