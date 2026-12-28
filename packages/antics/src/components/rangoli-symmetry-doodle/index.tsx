import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, TAU, clamp, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'

export interface RangoliSymmetryDoodleProps extends AnticProps {
  /** Optional content above the floor, such as an empty-state message. It keeps its clicks. */
  children?: ReactNode
  /** One bowl of powder per colour. */
  powderColors?: string[]
  /** How many times each stroke is repeated around the middle. Default 8. */
  fold?: number
  /** Width of the powder line in px. Default 6. */
  thickness?: number
  /** Height of the drawing floor in px. Default 300. */
  height?: number
  /** Start with a small pattern already laid. Default true. */
  starter?: boolean
  /** Colour of the broom's bristles. Default `"#d9a441"`. */
  broomColor?: string
  className?: string
  style?: CSSProperties
}

const POWDER = ['#ff3f7f', '#ffc62e', '#19b8a6', '#fdf7ee', '#7c5cff', '#ff7a2b']
const ROW = 58

/**
 * A patch of floor and a row of powder bowls. Drag to pour coloured powder:
 * every stroke is mirrored around the middle and grows into a rangoli.
 * Tap the broom (or double-click) and it sweeps the floor clean.
 */
export function RangoliSymmetryDoodle({
  children,
  powderColors = POWDER,
  fold = 8,
  thickness = 6,
  height = 300,
  starter = true,
  broomColor = '#d9a441',
  className,
  style,
  ...schedule
}: RangoliSymmetryDoodleProps) {
  const enabled = useEnabled(schedule)
  const hues = powderColors.length ? powderColors : POWDER
  const [bowl, setBowl] = useState(0)
  const color = hues[bowl % hues.length]
  const s = useRef({
    readColor: (c: string) => c,
    floor: null as HTMLCanvasElement | null, // the laid powder
    down: false,
    look: '',
    fresh: true,
    px: 0,
    py: 0,
    sweep: 0, // 0 resting, otherwise seconds into the sweep
    bx: 0,
    by: 0,
    dust: [] as { x: number; y: number; vx: number; vy: number; life: number; c: string }[],
  }).current
  const n = clamp(Math.round(fold), 2, 24)

  /** Pour a line of powder from one point to the next, and all its reflections. */
  const pour = (x0: number, y0: number, x1: number, y1: number, c: string, size: number) => {
    const f = s.floor!
    const g = f.getContext('2d')!
    const len = Math.hypot(x1 - x0, y1 - y0)
    const grains = Math.min(40, 3 + len * 0.55)
    g.strokeStyle = g.fillStyle = s.readColor(c)
    g.lineCap = 'round'
    const specks: number[] = []
    for (let i = 0; i < grains; i++) {
      const u = Math.random()
      const a = rand(0, TAU)
      const r = size * (0.42 + Math.random() ** 2 * 0.9)
      specks.push(x0 + (x1 - x0) * u + Math.cos(a) * r, y0 + (y1 - y0) * u + Math.sin(a) * r, rand(0.4, 1.15), i % 5 ? 0 : 1)
    }
    for (let k = 0; k < n * 2; k++) {
      g.save()
      g.translate(f.width / 4, f.height / 4)
      g.rotate((((k / 2) | 0) / n) * TAU)
      if (k % 2) g.scale(1, -1)
      g.lineWidth = size
      g.beginPath()
      g.moveTo(x0, y0)
      g.lineTo(x1 + 0.01, y1)
      g.stroke()
      for (let i = 0; i < specks.length; i += 4) {
        g.beginPath()
        g.arc(specks[i], specks[i + 1], specks[i + 2], 0, TAU)
        g.fill()
      }
      // a few grains catch the light or lie in shade, so it reads as powder
      for (let i = 0; i < specks.length; i += 8) {
        g.fillStyle = i % 16 ? 'rgba(255,255,255,.35)' : 'rgba(0,0,0,.18)'
        g.fillRect(specks[i] * 0.4 + x1 * 0.6, specks[i + 1] * 0.4 + y1 * 0.6, 1.1, 1.1)
      }
      g.restore()
    }
  }

  const lay = () => {
    // starter: a small lotus, drawn with the same strokes a visitor would make
    const line = (c: string, size: number, at: (u: number) => [number, number]) => {
      let [x, y] = at(0)
      for (let i = 1; i <= 14; i++) {
        const [a, b] = at(i / 14)
        pour(x, y, a, b, c, size)
        x = a
        y = b
      }
    }
    const R = height * 0.32
    const polar = (r: number, a: number): [number, number] => [Math.cos(a) * r, Math.sin(a) * r]
    const half = Math.PI / n
    line(hues[1 % hues.length], 5, (u) => polar(R * 0.16, u * half))
    line(hues[0], 5, (u) => polar(R * (0.26 + u * 0.36), Math.sin(u * Math.PI) * half * 0.8))
    line(hues[2 % hues.length], 4, (u) => polar(R * (0.52 + u * 0.48), half * (1 - Math.sin(u * Math.PI) * 0.6)))
    line(hues[3 % hues.length], 5, (u) => polar(R * 0.8, u * 0.03))
  }

  const draw = ({ ctx, w, h, dt, pointer, reduced, readColor }: Frame) => {
    s.readColor = readColor
    const top = h - height
    const cx = w / 2
    const cy = top + (height - ROW) / 2
    const fh = height - ROW
    if (w < 1) return false
    const look = [starter, n, ...hues.map(readColor)].join()
    if (s.look !== look && s.fresh) s.floor = null // nobody has drawn yet: lay the first pattern again
    s.look = look
    if (!s.floor || s.floor.width !== Math.round(w * 2) || s.floor.height !== fh * 2) {
      // keep the drawing centred when the floor changes size
      const old = s.floor
      const f = (s.floor = document.createElement('canvas'))
      f.width = Math.round(w * 2)
      f.height = fh * 2
      const g = f.getContext('2d')!
      if (old) g.drawImage(old, (f.width - old.width) / 2, (f.height - old.height) / 2)
      g.scale(2, 2)
      if (!old && starter) lay()
    }
    ctx.clearRect(0, 0, w, h)

    if (s.down) {
      const x = pointer.x
      const y = clamp(pointer.y, top, top + fh)
      if (x !== s.px || y !== s.py || !pointer.down) {
        pour(s.px - cx, s.py - cy, x - cx, y - cy, color, thickness)
        if (!reduced && s.dust.length < 90) s.dust.push({ x: x + rand(-3, 3), y, vx: rand(-20, 20), vy: rand(-30, 10), life: 0.5, c: color })
      }
      s.px = x
      s.py = y
      if (!pointer.down) s.down = false
    }

    /* the broom crosses the floor in three strokes, pushing the powder off */
    const step = Math.min(46, (w - 60) / hues.length)
    const homeX = cx + (hues.length * step) / 2 + 6
    const homeY = h - 30
    let lean = 0.5
    if (s.sweep) {
      const last = Math.min(1, s.sweep / 1.5)
      s.sweep += reduced ? 9 : dt
      const u = Math.min(1, s.sweep / 1.5)
      const at = (v: number): [number, number] => [cx - Math.cos(v * 3 * Math.PI) * (w / 2 - 20), top + v * fh]
      const f = s.floor.getContext('2d')!
      f.save()
      f.globalCompositeOperation = 'destination-out'
      f.lineWidth = fh * 0.62
      f.lineCap = 'round'
      f.beginPath()
      for (let i = 0; i <= 6; i++) {
        const [x, y] = at(last + ((u - last) * i) / 6)
        f.lineTo(x, y - top)
        if (!reduced && s.dust.length < 90 && u < 1) {
          const dir = Math.sign(Math.sin(u * 3 * Math.PI))
          s.dust.push({ x, y: y + rand(-fh * 0.25, fh * 0.25), vx: dir * rand(60, 380), vy: rand(-110, 40), life: rand(0.4, 0.9), c: hues[(Math.random() * hues.length) | 0] })
        }
      }
      f.stroke()
      if (u >= 1) f.clearRect(0, 0, w, fh)
      f.restore()
      ;[s.bx, s.by] = at(u)
      lean = Math.sin(u * 3 * Math.PI) * -0.7
      if (s.sweep >= 1.5) s.sweep = 0
    }
    const e = Math.min(1, dt * 9)
    if (!s.sweep) {
      s.bx = reduced || !s.bx ? homeX : s.bx + (homeX - s.bx) * e
      s.by = reduced || !s.by ? homeY : s.by + (homeY - s.by) * e
    }

    ctx.drawImage(s.floor, 0, top, w, fh)
    // the dot the pattern grows from
    ctx.fillStyle = 'rgba(150,160,185,.55)'
    ctx.beginPath()
    ctx.arc(cx, cy, 2, 0, TAU)
    ctx.fill()

    for (let i = s.dust.length - 1; i >= 0; i--) {
      const p = s.dust[i]
      p.life -= dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.vy += 140 * dt
      if (p.life <= 0) {
        s.dust.splice(i, 1)
        continue
      }
      ctx.globalAlpha = Math.min(0.55, p.life)
      ctx.fillStyle = p.c
      ctx.beginPath()
      ctx.arc(p.x, p.y, 2 + (1 - p.life) * 5, 0, TAU)
      ctx.fill()
    }
    ctx.globalAlpha = 1

    /* brass bowls of powder */
    hues.forEach((c, i) => {
      const x = cx + (i - hues.length / 2) * step
      const y = h - 20 - (i === bowl ? 7 : 0)
      const r = (i === bowl ? 20 : 17) * (step / 46)
      if (i === bowl) {
        ctx.fillStyle = 'rgba(0,0,0,.35)'
        ctx.beginPath()
        ctx.ellipse(x, h - 7, 13, 3, 0, 0, TAU)
        ctx.fill()
      }
      ctx.fillStyle = c
      ctx.beginPath()
      ctx.moveTo(x - r * 0.85, y - 3)
      ctx.quadraticCurveTo(x, y - r * 1.55, x + r * 0.85, y - 3)
      ctx.fill()
      ctx.fillStyle = 'rgba(255,255,255,.28)'
      ctx.beginPath()
      ctx.moveTo(x - r * 0.62, y - 3)
      ctx.quadraticCurveTo(x - r * 0.2, y - r * 0.9, x - r * 0.05, y - r * 0.82)
      ctx.quadraticCurveTo(x - r * 0.2, y - 6, x - r * 0.15, y - 3)
      ctx.fill()
      const g = ctx.createLinearGradient(x - r, 0, x + r, 0)
      g.addColorStop(0, '#8a5a1c')
      g.addColorStop(0.35, '#ffe39a')
      g.addColorStop(0.6, '#d39a3a')
      g.addColorStop(1, '#7a4c14')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.moveTo(x - r, y - 4)
      ctx.lineTo(x + r, y - 4)
      ctx.quadraticCurveTo(x + r * 0.8, y + r * 0.72, x, y + r * 0.72)
      ctx.quadraticCurveTo(x - r * 0.8, y + r * 0.72, x - r, y - 4)
      ctx.fill()
      ctx.fillStyle = '#fff0c0'
      ctx.fillRect(x - r, y - 5, r * 2, 1.6)
    })

    /* the broom: a bundle of soft grass tied with thread */
    ctx.save()
    ctx.translate(s.bx, s.by)
    ctx.rotate(lean)
    const big = s.sweep ? 1.9 : 1
    ctx.scale(big, big)
    ctx.lineCap = 'round'
    ctx.lineWidth = 2
    for (let i = -7; i <= 7; i++) {
      ctx.strokeStyle = broomColor
      ctx.beginPath()
      ctx.moveTo(i * 0.4, -16)
      ctx.quadraticCurveTo(i * 0.9, 4, i * 2.1 - lean * 5, 22 - Math.abs(i) * 0.4)
      ctx.stroke()
      if (i % 2) {
        ctx.strokeStyle = 'rgba(70,35,0,.35)'
        ctx.stroke()
      }
    }
    ctx.strokeStyle = '#7d4a21'
    ctx.lineWidth = 6
    ctx.beginPath()
    ctx.moveTo(0, -16)
    ctx.lineTo(0, -29)
    ctx.stroke()
    ctx.strokeStyle = '#d43a4f'
    ctx.lineWidth = 2.4
    ctx.beginPath()
    for (const y of [-15, -11, -26]) {
      ctx.moveTo(-3.2, y)
      ctx.lineTo(3.2, y)
    }
    ctx.stroke()
    ctx.restore()

    if (reduced) return false
    return s.down || s.sweep > 0 || s.dust.length > 0 || Math.hypot(s.bx - homeX, s.by - homeY) > 0.4
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)
  useEffect(
    () => () => {
      s.floor = null
    },
    [],
  )
  const clean = () => {
    if (!s.sweep) s.sweep = 1e-6
    s.fresh = false
    wake()
  }
  const step = `min(46px, (100% - 60px) / ${hues.length})`
  const plain: CSSProperties = { position: 'absolute', padding: 0, border: 0, background: 'none', cursor: 'pointer', bottom: 0, height: 48, zIndex: 2 }

  return (
    <AnticHost canvasRef={ref} className={className} style={{ width: '100%', ...style }}>
      {children}
      <div style={{ height, position: 'relative' }}>
        <div
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button || !enabled) return
            const c = ref.current!.getBoundingClientRect()
            s.down = true
            s.fresh = false
            s.px = e.clientX - c.left
            s.py = e.clientY - c.top
          }}
          onDoubleClick={clean}
          onMouseDown={(e) => e.preventDefault()}
          style={{ position: 'absolute', inset: `0 0 ${ROW}px`, cursor: 'crosshair', touchAction: 'none' }}
        />
        {enabled &&
          hues.map((_, i) => (
            <button key={i} type="button" aria-label={`Powder ${i + 1} of ${hues.length}`} aria-pressed={i === bowl} onClick={() => setBowl(i)} style={{ ...plain, width: 42, left: `calc(50% - 21px + ${i - hues.length / 2} * ${step})` }} />
          ))}
        {enabled && <button type="button" aria-label="Sweep the floor clean" onClick={clean} style={{ ...plain, width: 40, height: 58, left: `calc(50% - 14px + ${hues.length / 2} * ${step})` }} />}
      </div>
    </AnticHost>
  )
}
