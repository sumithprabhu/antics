import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, TAU, clamp, lerp, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'

export interface BlackCatLedgeWalkProps extends AnticProps {
  /** A card, or a piece of page with several things to walk on. */
  children: ReactNode
  /** Which elements inside have a top edge the cat may use. Default: each direct child. */
  ledges?: string
  /** Cat size, 1 is normal. */
  size?: number
  /** Fur colour. */
  color?: string
  /** Eye colour. */
  eyeColor?: string
  /** Colours of the ornaments. */
  ornamentColors?: string[]
  /** How many ornaments can stand about at once. Default 6. */
  maxOrnaments?: number
  /** Called each time the cat has knocked something off. */
  onKnock?: () => void
  className?: string
  style?: CSSProperties
}

interface Ornament {
  ledge: number
  x: number
  y: number
  vx: number
  vy: number
  a: number
  va: number
  /** 0 dropping in, 1 standing, 2 pushed over the edge. */
  state: number
  kind: number
  /** Picks its colour out of the list, 0..1. */
  tint: number
  taps: number
}
interface Shard {
  x: number
  y: number
  vx: number
  vy: number
  a: number
  r: number
  color: string
}
interface Ledge {
  el: Element
  l: number
  r: number
  y: number
}

const SIDE = 30
const BELOW = 40
const SIT = 0
const WALK = 1
const JUMP = 2
const { sin, cos, min, max, abs, hypot, PI } = Math

/**
 * A black cat sits on the top edge of your cards. Click an edge to put an
 * ornament there and the cat comes over, looks you in the eye, and pushes it
 * off. Click the cat to stroke it.
 */
export function BlackCatLedgeWalk({
  children,
  ledges,
  size = 1,
  color = '#37324a',
  eyeColor = '#f7d84a',
  ornamentColors = ['#ff7a59', '#4cc3ff', '#ffd166', '#b88cff'],
  maxOrnaments = 6,
  onKnock,
  className,
  style,
  ...schedule
}: BlackCatLedgeWalkProps) {
  const enabled = useEnabled(schedule)
  const host = useRef<HTMLDivElement | null>(null)
  const top = 74 * size + 12
  const s = useRef({
    x: -1,
    y: 0,
    on: 0,
    dir: 1,
    mode: SIT,
    step: 0,
    /** Jump: where from, where to, how far along. */
    j: { x0: 0, y0: 0, x1: 0, k: 0, to: 0 },
    /** Paw out, 0..1, and the beat of a tapping paw. */
    paw: 0,
    tap: 0,
    pawX: 1,
    /** Seconds of purring left. */
    purr: 0,
    tail: 0,
    things: [] as Ornament[],
    shards: [] as Shard[],
    ledges: [] as Ledge[],
    first: true,
    cursor: '',
  }).current

  const measure = () => {
    const el = host.current
    if (!el) return
    const own = ':scope > :not(canvas)'
    let list = el.querySelectorAll(own)
    try {
      list = el.querySelectorAll(ledges || own)
    } catch {
      // not a valid selector: keep to the direct children
    }
    const box = ref.current?.getBoundingClientRect()
    if (!box) return
    s.ledges = [...list].map((e) => {
      const r = e.getBoundingClientRect()
      return { el: e, l: r.left - box.left, r: r.right - box.left, y: r.top - box.top }
    })
  }
  const put = (ledge: number, x: number, drop = 60) => {
    if (s.things.filter((o) => o.state < 2).length >= maxOrnaments) return
    const L = s.ledges[ledge]
    s.things.push({ ledge, x: clamp(x, L.l + 14, L.r - 14), y: L.y - drop, vx: 0, vy: 0, a: 0, va: 0, state: drop ? 0 : 1, kind: (rand() * 3) | 0, tint: rand(), taps: 0 })
  }
  const leap = (to: number, x: number) => {
    const L = s.ledges[to]
    s.mode = JUMP
    s.j = { x0: s.x, y0: s.y, x1: clamp(x, L.l + 20, L.r - 20), k: 0, to }
    s.dir = s.j.x1 > s.x ? 1 : -1
  }
  const overCat = (x: number, y: number) => abs(x - s.x) < 22 * size && y < s.y + 4 && y > s.y - 58 * size
  /** The ledge whose top edge is under this point, or -1. */
  const edgeAt = (x: number, y: number) => s.ledges.findIndex((L) => x > L.l && x < L.r && y > L.y - 30 && y < L.y + 9)

  const draw = ({ ctx, w, h, dt, t, pointer, reduced }: Frame) => {
    measure()
    const { things, shards } = s
    ctx.clearRect(0, 0, w, h)
    if (!s.ledges.length) return false
    s.on = min(s.on, s.ledges.length - 1)
    const L = s.ledges[s.on]
    if (s.first) {
      s.first = false
      s.x = L.l + (L.r - L.l) * 0.3
      put(s.on, L.l + (L.r - L.l) * 0.72, 0)
    }
    const { x: px, y: py } = pointer
    const near = pointer.inside && hypot(px - s.x, py - s.y + 30 * size) < 95 * size
    const hot = pointer.inside && (overCat(px, py) || edgeAt(px, py) >= 0)
    if ((hot ? 'pointer' : '') !== s.cursor) document.documentElement.style.cursor = s.cursor = hot ? 'pointer' : ''

    /* ornaments: land, wait, and go over the edge */
    for (let i = things.length - 1; i >= 0; i--) {
      const o = things[i]
      const color = ornamentColors[(o.tint * ornamentColors.length) | 0]
      if (o.ledge >= s.ledges.length) {
        things.splice(i, 1)
        continue
      }
      const floor = s.ledges[o.ledge].y
      if (o.state === 1) o.y = floor
      else {
        o.vy += 1300 * dt
        o.y += o.vy * dt
        o.x += o.vx * dt
        o.a += o.va * dt
        if (!o.state && (o.y >= floor || reduced)) {
          o.y = floor
          o.vy *= -0.3
          if (abs(o.vy) < 60 || reduced) {
            o.state = 1
            o.vy = 0
          }
        }
        // smashes on the ledge below, or at the bottom
        const under = o.state === 2 ? s.ledges.find((q) => q.y > floor + 20 && o.x > q.l && o.x < q.r && o.y > q.y && o.y - o.vy * dt <= q.y + 1) : undefined
        if (under || o.y > h - 4 || (reduced && o.state === 2)) {
          const y = under ? under.y : h - 4
          for (let k = 0; k < 12 && !reduced; k++) shards.push({ x: o.x, y: y - 6, vx: rand(-170, 170), vy: rand(-280, -60), a: rand(0, 6), r: rand(2.5, 6.5), color: k % 4 ? color : '#6b4a33' })
          things.splice(i, 1)
          onKnock?.()
          continue
        }
      }
      ctx.save()
      ctx.translate(o.x, o.y)
      ctx.rotate(o.a)
      ctx.scale(size * 1.1, size * 1.1)
      ornament(ctx, o.kind, color)
      ctx.restore()
    }

    /* the cat makes up its mind */
    const target = things.find((o) => o.state === 1 && o.ledge === s.on) ?? things.find((o) => o.state === 1)
    let busy = false
    s.purr = max(0, s.purr - dt)
    let reach = 0
    if (s.mode === JUMP) {
      busy = true
      const j = s.j
      j.k = min(1, j.k + dt / 0.55)
      const u = clamp((j.k - 0.18) / 0.82, 0, 1) // a crouch before the spring
      s.x = lerp(j.x0, j.x1, u)
      const to = s.ledges[j.to]?.y ?? j.y0
      s.y = lerp(j.y0, to, u) - sin(u * PI) * (46 * size + max(0, to - j.y0) * 0.1)
      if (j.k === 1) {
        s.on = j.to
        s.mode = SIT
      }
    } else {
      s.y = L.y
      s.x = clamp(s.x, L.l + 14, max(L.l + 14, L.r - 14))
      if (s.purr > 0) s.mode = SIT
      else if (target && !reduced) {
        busy = true
        if (target.ledge !== s.on) {
          leap(target.ledge, target.x - 60)
        } else {
          // stand one paw's length away, on whichever side there is room
          const gap = 33 * size
          const side = target.x - L.l < gap + 16 ? 1 : target.x > s.x || L.r - target.x < gap + 16 ? -1 : 1
          const d = target.x + side * gap - s.x
          if (abs(d) > 3) {
            s.mode = WALK
            s.dir = Math.sign(d)
            s.x += clamp(d, -105 * size * dt, 105 * size * dt)
            s.step += dt * 10
            s.tap = 0
          } else {
            s.mode = SIT
            s.dir = -side
            s.pawX = -side
            s.tap += dt
            // look up at you, then tap, tap, shove
            const beat = [0.7, 1.15, 1.6][target.taps] ?? 9
            reach = s.tap > beat - 0.16 && s.tap < beat + 0.14 ? 1 : s.tap > 0.45 ? 0.35 : 0
            if (s.tap > beat) {
              target.taps++
              if (target.taps < 3) target.a = -side * 0.09 * target.taps
              else {
                target.state = 2
                target.vx = -side * 26
                target.vy = -70
                target.va = -side * 5
              }
            }
          }
        }
      } else if (s.mode === WALK) s.mode = SIT
      else if (near && !target) {
        // a lazy swat at the cursor
        s.pawX = px > s.x ? 1 : -1
        reach = hypot(px - s.x, py - s.y + 24 * size) < 70 * size ? 0.55 + 0.45 * sin(t * 13) : 0
        busy = reach > 0
      }
    }
    s.paw += (reach - s.paw) * min(1, dt * 22)
    s.tail += dt * (s.purr ? 5 : 2.6)

    /* shards */
    for (let i = shards.length - 1; i >= 0; i--) {
      const p = shards[i]
      p.vy += 900 * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.a += dt * 9
      if (p.y > h + 8) {
        shards.splice(i, 1)
        continue
      }
      ctx.save()
      ctx.globalAlpha = clamp((h + 8 - p.y) / 24, 0, 1)
      ctx.translate(p.x, p.y)
      ctx.rotate(p.a)
      ctx.fillStyle = p.color
      ctx.fillRect(-p.r, -p.r / 2, p.r * 2, p.r)
      ctx.restore()
    }

    /* the cat; its eyes follow what fell, the ornament, or you */
    const fell = things.find((o) => o.state === 2)
    const look = fell ?? (target && s.tap ? (s.tap > 0.55 ? target : null) : pointer.inside ? pointer : null)
    const lx = look ? look.x - s.x : 0
    const ly = look ? look.y - s.y + 36 * size : 0
    const ld = hypot(lx, ly) + 24
    ctx.save()
    ctx.translate(s.x, s.y)
    ctx.scale(size, size)
    if (s.mode === WALK) walking(ctx, color, eyeColor, s.dir, s.step, s.tail)
    else if (s.mode === JUMP) {
      const u = s.j.k
      if (u >= 0.18) ctx.rotate(-s.dir * 0.5 * cos(u * PI))
      walking(ctx, color, eyeColor, s.dir, u < 0.18 ? 0 : 1.2, s.tail)
    } else sitting(ctx, color, eyeColor, { lx: lx / ld, ly: ly / ld, paw: s.paw, side: s.pawX, tail: s.tail, purr: s.purr > 0, down: fell ? 4 : 0 })
    ctx.restore()
    /* hearts while it is stroked */
    if (s.purr > 0 && !reduced) {
      ctx.fillStyle = '#ff6f91'
      for (let i = 0; i < 3; i++) {
        const u = (t * 0.8 + i / 3) % 1
        ctx.save()
        ctx.translate(s.x + sin(i * 3 + t * 2) * 16 * size, s.y - (50 + u * 26) * size)
        ctx.scale(size * 0.6, size * 0.6)
        ctx.globalAlpha = sin(u * PI)
        ctx.fill(new Path2D('M0 8C-14-2-8-12 0-5 8-12 14-2 0 8z'))
        ctx.restore()
      }
    }

    const falling = things.some((o) => o.state !== 1)
    return !reduced && (busy || near || falling || shards.length > 0 || s.purr > 0 || abs(s.paw - reach) > 0.02)
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)

  const act = useRef(put)
  act.current = put

  useEffect(() => {
    const el = host.current
    if (!el || !enabled) return
    const press = (e: MouseEvent) => {
      if (e.button) return
      const r = ref.current?.getBoundingClientRect()
      if (!r) return
      const x = e.clientX - r.left
      const y = e.clientY - r.top
      if (overCat(x, y)) s.purr = 2.4
      else {
        const i = edgeAt(x, y)
        if (i < 0) return
        act.current(i, x)
        s.tap = min(s.tap, 0.2)
      }
      wake()
    }
    const focus = (e: FocusEvent) => {
      // whatever you are working on is where a cat wants to be
      const i = s.ledges.findIndex((L) => L.el.contains(e.target as Element))
      if (i < 0 || i === s.on || s.mode === JUMP) return
      leap(i, s.x)
      wake()
    }
    window.addEventListener('mousedown', press)
    el.addEventListener('focusin', focus)
    return () => {
      window.removeEventListener('mousedown', press)
      el.removeEventListener('focusin', focus)
      if (s.cursor) document.documentElement.style.cursor = s.cursor = ''
      s.things.length = s.shards.length = 0
      s.first = true
      s.mode = SIT
      s.on = s.tap = 0
    }
  }, [enabled, size])

  return (
    <AnticHost canvasRef={ref} hostRef={host} bleed={[top, SIDE, BELOW, SIDE]} className={className} style={style}>
      {children}
    </AnticHost>
  )
}

const RIM = 'rgba(205,210,255,.42)'

function fur(ctx: CanvasRenderingContext2D, color: string, d: string) {
  const p = new Path2D(d)
  ctx.strokeStyle = RIM
  ctx.lineWidth = 2.4
  ctx.stroke(p)
  ctx.fillStyle = color
  ctx.fill(p)
}
function limb(ctx: CanvasRenderingContext2D, color: string, width: number, x0: number, y0: number, cx: number, cy: number, x1: number, y1: number) {
  ctx.lineCap = 'round'
  for (const [style, extra] of [
    [RIM, 2.4],
    [color, 0],
  ] as const) {
    ctx.beginPath()
    ctx.moveTo(x0, y0)
    ctx.quadraticCurveTo(cx, cy, x1, y1)
    ctx.strokeStyle = style
    ctx.lineWidth = width + extra
    ctx.stroke()
  }
}

const HEAD = 'M-11.5-1C-13-8-12.5-15-10.5-18.5L-4.5-12.5Q0-13.6 4.5-12.5L10.5-18.5C12.5-15 13-8 11.5-1 9.5 8-9.5 8-11.5-1z'

function face(ctx: CanvasRenderingContext2D, color: string, eyes: string, lx: number, ly: number, shut: boolean) {
  fur(ctx, color, HEAD)
  ctx.fillStyle = 'rgba(255,140,170,.5)'
  ctx.fill(new Path2D('M-9.6-14.5L-6-11-9.8-8.5zM9.6-14.5L6-11 9.8-8.5z'))
  for (const d of [-1, 1]) {
    ctx.beginPath()
    if (shut) {
      ctx.arc(d * 5, -3.5, 2.8, PI + 0.3, TAU - 0.3)
      ctx.strokeStyle = eyes
      ctx.lineWidth = 1.5
      ctx.stroke()
      continue
    }
    ctx.ellipse(d * 5, -3.8, 3.4, 3.7, 0, 0, TAU)
    ctx.fillStyle = eyes
    ctx.fill()
    ctx.beginPath()
    ctx.ellipse(d * 5 + lx * 1.7, -3.8 + ly * 1.5, 1.3, 2.7, 0, 0, TAU)
    ctx.fillStyle = '#120e1c'
    ctx.fill()
  }
  ctx.fillStyle = '#ff9db4'
  ctx.fill(new Path2D('M-1.6 .6H1.6L0 2.4z'))
  ctx.strokeStyle = 'rgba(225,228,255,.55)'
  ctx.lineWidth = 0.7
  ctx.stroke(new Path2D('M-5 2L-15 .5M-5 3.4L-14.5 4.6M5 2L15 .5M5 3.4L14.5 4.6'))
}

/** Facing you, tail hanging over the edge. */
function sitting(ctx: CanvasRenderingContext2D, color: string, eyes: string, p: { lx: number; ly: number; paw: number; side: number; tail: number; purr: boolean; down: number }) {
  const { paw, side, purr } = p
  const sway = sin(p.tail) * 7
  limb(ctx, color, 5.5, -side * 11, -4, -side * 21, 4, -side * 17 + sway, 21)
  fur(ctx, color, 'M-15 0C-19-12-10-24-8.5-33H8.5C10-24 19-12 15 0z')
  // front legs; one of them comes up to swat
  limb(ctx, color, 6, -side * 5, -14, -side * 5.5, -8, -side * 5, -2)
  const k = paw
  limb(ctx, color, 6, side * 5, -15, side * (5.5 + 11 * k), -8 - 9 * k, side * (5 + 22 * k), -2 - 13 * k)
  ctx.save()
  ctx.translate(p.lx * 2.4, -38 + p.down + max(0, p.ly) * 2)
  ctx.rotate(p.lx * 0.13 + (purr ? 0.12 : 0))
  ctx.scale(1.12, 1.12)
  face(ctx, color, eyes, p.lx, p.ly, purr)
  ctx.restore()
}

/** From the side, on the move. */
function walking(ctx: CanvasRenderingContext2D, color: string, eyes: string, dir: number, step: number, tail: number) {
  ctx.save()
  ctx.scale(dir, 1)
  const bob = abs(sin(step)) * 1.2
  ctx.translate(0, -bob)
  limb(ctx, color, 5, -17, -20, -30, -22, -30 + sin(tail * 1.7) * 3, -40)
  const leg = (x: number, phase: number) => {
    const sw = sin(step + phase) * 7
    limb(ctx, color, 5, x, -14, x + sw * 0.2 + 1, -8, x + sw, -2 + bob - max(0, cos(step + phase)) * 4)
  }
  leg(-13, PI)
  leg(12, 0)
  fur(ctx, color, 'M-20-16C-21-27-8-26 0-24.5 8-24 14-28 18-24 21-17 15-9 6-9.5-3-9-18-6-20-16z')
  leg(-10, 0)
  leg(15, PI)
  ctx.translate(23, -28)
  ctx.scale(0.95, 0.95)
  face(ctx, color, eyes, 0.6, 0, false)
  ctx.restore()
}

/** A pot plant, a mug or a vase, standing on 0,0. */
function ornament(ctx: CanvasRenderingContext2D, kind: number, color: string) {
  const fill = (style: string, d: string) => {
    ctx.fillStyle = style
    ctx.fill(new Path2D(d))
  }
  let body = 'M-8-13H8L6 0H-6zM-9.5-16.500H9.500V-12H-9.500z'
  if (kind === 0) fill('#58b368', 'M0-16C-14-18-15-28-12-31-4-30 0-24 0-16 2-28 6-34 9-35 14-30 10-20 0-16-2-28-3-34 0-39 5-34 4-24 0-16z')
  else if (kind === 1) {
    body = 'M-8-17H8V-2Q8 0 6 0H-6Q-8 0-8-2z'
    ctx.strokeStyle = color
    ctx.lineWidth = 3
    ctx.strokeRect(6, -13, 7, 8)
  } else {
    body = 'M-4-26H4C3-20 10-15 9-8 8-2 6 0 4 0H-4C-6 0-8-2-9-8-10-15-3-20-4-26z'
    fill('#ff8fb0', 'M0-24L-8-38a4 4 0 1 1 7 0L0-24 3-37a4 4 0 1 1 6 1z')
  }
  fill(color, body)
  fill('rgba(255,255,255,.32)', 'M-5.5-12H-2.500L-3-2H-5z')
}
