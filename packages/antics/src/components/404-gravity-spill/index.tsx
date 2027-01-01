import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, clamp, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'

export interface GravitySpill404Props extends AnticProps {
  /** Your 404 page. Its words and pictures fall; links, buttons and fields stay where they are. */
  children: ReactNode
  /** Has it been spilled? Leave out to let clicks decide. */
  spilled?: boolean
  /** Called when the page spills (`true`) or is put back (`false`). */
  onChange?: (spilled: boolean) => void
  /** Text of the button that puts everything back. Default `"Put it back"`. */
  resetLabel?: string
  /** Selector for what never falls. An empty selector pins nothing. Default `'a,button,input,select,textarea,label,[data-pin]'`. */
  pin?: string
  /** Pull in px/s². Default 2200. */
  gravity?: number
  /** How bouncy the pieces are, 0 to 0.7. Default 0.25. */
  bounce?: number
  /** Text this many px tall or more breaks into single letters. Default 40. */
  breakAt?: number
  /** Most pieces that will fall. Default 60. */
  maxObjects?: number
  className?: string
  style?: CSSProperties
}

interface Body {
  el: HTMLElement
  /** Home corner. */
  l: number
  t: number
  w: number
  h: number
  /** Centre, angle, and their speeds. */
  x: number
  y: number
  a: number
  vx: number
  vy: number
  va: number
  /** One over mass and one over inertia. 0 is fixed. */
  im: number
  ii: number
  c: number
  s: number
  r: number
  /** Last spot it was seen resting at. */
  rx?: number
  ry?: number
}

const PIN = 'a,button,input,select,textarea,label,[data-pin]'

/**
 * Click the 404 page and it comes loose: the digits, every word and the
 * picture tumble down, land on the buttons that stayed put and pile up on the
 * floor. Throw the pieces about, or click an empty spot to make them jump.
 */
export function GravitySpill404({
  children,
  spilled,
  onChange,
  resetLabel = 'Put it back',
  pin = PIN,
  gravity = 2200,
  bounce = 0.25,
  breakAt = 40,
  maxObjects = 60,
  className,
  style,
  ...schedule
}: GravitySpill404Props) {
  const pinSelector = pin.trim()
  const enabled = useEnabled(schedule)
  const [own, setOwn] = useState(false)
  const on = enabled && (spilled ?? own)
  const page = useRef<HTMLDivElement | null>(null)
  const layer = useRef<HTMLDivElement | null>(null)
  const finishRestore = useRef<(() => void) | null>(null)
  const s = useRef({ bodies: [] as Body[], held: null as Body | null, gx: 0, gy: 0, calm: 0, cx: 0, cy: 0 }).current

  const toggle = (v: boolean) => {
    setOwn(v)
    onChange?.(v)
  }

  /** Copy every loose word and picture into the falling layer and hide the originals. */
  const loosen = () => {
    const root = page.current!
    const o = root.getBoundingClientRect()
    const add = (el: HTMLElement, r: DOMRect, fixed = false) => {
      if (r.width < 2 || r.height < 2 || (!fixed && s.bodies.length >= maxObjects)) return
      const m = Math.sqrt(r.width * r.height) // gentler than area, so big letters do not crush small words
      const b: Body = { el, l: r.left - o.left, t: r.top - o.top, w: r.width, h: r.height, x: 0, y: 0, a: 0, vx: 0, vy: 0, va: 0, im: fixed ? 0 : 1 / m, ii: fixed ? 0 : 12 / (m * (r.width ** 2 + r.height ** 2)), c: 1, s: 0, r: Math.hypot(r.width, r.height) / 2 }
      b.x = b.l + b.w / 2
      b.y = b.t + b.h / 2
      s.bodies.push(b)
      if (fixed) return
      Object.assign(el.style, { position: 'absolute', left: b.l + 'px', top: b.t + 'px', width: b.w + 'px', height: b.h + 'px', margin: 0, pointerEvents: 'auto', cursor: 'grab', touchAction: 'none', willChange: 'transform' })
      layer.current!.append(el)
      // the click is a thump: whatever is near it flies
      const dx = b.x - s.cx
      const dy = b.y - s.cy
      const near = 260 / (60 + Math.hypot(dx, dy))
      b.vx = clamp(dx * near, -260, 260) + rand(-60, 60)
      b.vy = rand(-160, -30) * (1 + near)
      b.va = rand(-3, 3)
    }
    const walk = (node: Element) => {
      for (const child of node.childNodes) {
        if (child instanceof Element) {
          if (pinSelector && child.matches(pinSelector)) add(child as HTMLElement, child.getBoundingClientRect(), true)
          else if (child.matches('img,svg,canvas,video,[data-piece]')) add(child.cloneNode(true) as HTMLElement, child.getBoundingClientRect())
          else walk(child)
          continue
        }
        const text = child.textContent ?? ''
        const css = getComputedStyle(node)
        const big = parseFloat(css.fontSize) >= breakAt
        for (const m of text.matchAll(big ? /\S/g : /\S+/g)) {
          const range = document.createRange()
          range.setStart(child, m.index)
          range.setEnd(child, m.index + m[0].length)
          const r = range.getBoundingClientRect()
          const span = document.createElement('span')
          span.textContent = m[0]
          Object.assign(span.style, { font: css.font, color: css.color, letterSpacing: css.letterSpacing, textTransform: css.textTransform, lineHeight: r.height + 'px', whiteSpace: 'nowrap', textAlign: 'center' })
          if (big) {
            // letters are lighter than their line box: trim it to the ink
            const cut = r.height * 0.17
            add(span, new DOMRect(r.left, r.top + cut, r.width, r.height - cut * 2))
            span.style.lineHeight = r.height - cut * 2 + 'px'
          } else add(span, r)
        }
      }
    }
    walk(root)
    root.style.visibility = 'hidden'
    for (const b of s.bodies) if (!b.im) b.el.style.visibility = 'visible'
  }

  const restore = (fast: boolean) => {
    const old = s.bodies
    s.bodies = []
    s.held = null
    const show = () => {
      finishRestore.current = null
      for (const b of old) if (b.im) b.el.remove()
      else b.el.style.visibility = ''
      if (page.current && !s.bodies.length) page.current.style.visibility = ''
    }
    if (fast) return show()
    for (const b of old) if (b.im) {
      b.el.style.transition = `transform .55s cubic-bezier(.3,1.3,.5,1) ${rand(0, 0.12)}s`
      b.el.style.transform = 'none'
    }
    const timer = setTimeout(show, 700)
    finishRestore.current = () => {
      clearTimeout(timer)
      show()
    }
  }

  /** Points of `p` inside `q` push the two apart, with friction. */
  const hit = (p: Body, q: Body) => {
    // four corners, then four points along the long sides so thin words cannot cross
    for (let k = 0; k < 8; k++) {
      const lx = ((k & 1 ? p.w : -p.w) / 2) * (k > 3 ? 0.33 : 1)
      const ly = (k & 2 ? p.h : -p.h) / 2
      const rx = lx * p.c - ly * p.s
      const ry = lx * p.s + ly * p.c
      const dx = p.x + rx - q.x
      const dy = p.y + ry - q.y
      const u = dx * q.c + dy * q.s
      const v = dy * q.c - dx * q.s
      const ou = q.w / 2 - Math.abs(u)
      const ov = q.h / 2 - Math.abs(v)
      if (ou <= 0 || ov <= 0) continue
      const side = ou < ov
      const sg = Math.sign(side ? u : v) || 1
      push(p, q, side ? q.c * sg : -q.s * sg, side ? q.s * sg : q.c * sg, Math.min(ou, ov), rx, ry, dx, dy)
    }
  }
  const push = (p: Body, q: Body | null, nx: number, ny: number, deep: number, rx: number, ry: number, qx: number, qy: number) => {
    const im = p.im + (q?.im ?? 0)
    if (!im) return
    const vx = p.vx - p.va * ry - (q ? q.vx - q.va * qy : 0)
    const vy = p.vy + p.va * rx - (q ? q.vy + q.va * qx : 0)
    const vn = vx * nx + vy * ny
    const apply = (ax: number, ay: number, j: number) => {
      p.vx += ax * j * p.im
      p.vy += ay * j * p.im
      p.va += (rx * ay - ry * ax) * j * p.ii
      if (!q) return
      q.vx -= ax * j * q.im
      q.vy -= ay * j * q.im
      q.va -= (qx * ay - qy * ax) * j * q.ii
    }
    const mass = (ax: number, ay: number) => 1 / (im + (rx * ay - ry * ax) ** 2 * p.ii + (q ? (qx * ay - qy * ax) ** 2 * q.ii : 0))
    if (vn < 0) {
      const j = -(1 + (vn < -120 ? bounce : 0)) * vn * mass(nx, ny)
      apply(nx, ny, j)
      const vt = vy * nx - vx * ny
      apply(-ny, nx, clamp(-vt * mass(-ny, nx), -j * 0.55, j * 0.55))
    }
    const fix = (Math.max(0, deep - 0.4) * 0.3) / im
    p.x += nx * fix * p.im
    p.y += ny * fix * p.im
    if (q) {
      q.x -= nx * fix * q.im
      q.y -= ny * fix * q.im
    }
  }

  const draw = ({ w, h, dt, pointer, reduced }: Frame) => {
    const { bodies } = s
    if (!bodies.length) return false
    const step = (q: number) => {
      for (const b of bodies) {
        if (!b.im) continue
        if (b === s.held) {
          const gx = s.gx * b.c - s.gy * b.s
          const gy = s.gx * b.s + s.gy * b.c
          b.vx = clamp((pointer.x - b.x - gx) * 22, -2400, 2400)
          b.vy = clamp((pointer.y - b.y - gy) * 22, -2400, 2400)
          b.va += (gx * b.vy - gy * b.vx) * q * 0.0004 - b.va * q * 6
        } else b.vy += gravity * q
        // slow pieces settle instead of creeping
        if (b !== s.held && Math.abs(b.vx) < 24) b.vx *= Math.exp(-q * 8)
        b.va = clamp(b.va * Math.exp(-q * 0.6), -16, 16)
        b.x += b.vx * q
        b.y += b.vy * q
        b.a += b.va * q
        b.c = Math.cos(b.a)
        b.s = Math.sin(b.a)
      }
      for (let i = 0; i < bodies.length; i++) {
        const p = bodies[i]
        for (let j = i + 1; j < bodies.length; j++) {
          const o = bodies[j]
          const far = p.r + o.r
          if ((!p.im && !o.im) || Math.abs(p.x - o.x) > far || Math.abs(p.y - o.y) > far) continue
          hit(p, o)
          hit(o, p)
        }
        if (!p.im) continue
        for (let k = 0; k < 4; k++) {
          const lx = (k & 1 ? p.w : -p.w) / 2
          const ly = (k & 2 ? p.h : -p.h) / 2
          const rx = lx * p.c - ly * p.s
          const ry = lx * p.s + ly * p.c
          if (p.y + ry > h) push(p, null, 0, -1, p.y + ry - h, rx, ry, 0, 0)
          if (p.x + rx < 0) push(p, null, 1, 0, -p.x - rx, rx, ry, 0, 0)
          if (p.x + rx > w) push(p, null, -1, 0, p.x + rx - w, rx, ry, 0, 0)
        }
      }
    }
    if (reduced && !s.held) {
      // straight to the heap, once
      for (let i = 0; i < 400 && s.calm < 9; i++) step(1 / 180)
      s.calm = 9
    }
    else for (let i = 0; i < 6; i++) step(dt / 6)
    let moved = false
    for (const b of bodies) {
      if (!b.im) continue
      // a heap always trembles a little: only count pieces that really go somewhere
      if (Math.abs(b.x - (b.rx ?? 0)) + Math.abs(b.y - (b.ry ?? 0)) > 2.5) {
        b.rx = b.x
        b.ry = b.y
        moved = true
      }
      b.el.style.transform = `translate(${(b.x - b.w / 2 - b.l).toFixed(2)}px,${(b.y - b.h / 2 - b.t).toFixed(2)}px) rotate(${b.a.toFixed(4)}rad)`
    }
    if (!reduced) s.calm = moved ? 0 : s.calm + dt
    return !!s.held || (!reduced && s.calm < 0.6)
  }
  const { ref, wake } = useAnticCanvas(draw, enabled)

  useEffect(() => {
    if (!on) return
    // Remove returning pieces before the next spill takes over the same pins.
    finishRestore.current?.()
    loosen()
    s.calm = 0
    wake()
    return () => restore(!page.current?.isConnected || matchMedia('(prefers-reduced-motion: reduce)').matches)
  }, [on])

  useEffect(() => () => finishRestore.current?.(), [])

  useEffect(() => {
    const host = page.current?.parentElement
    if (!host || !enabled) return
    const down = (e: PointerEvent) => {
      if (e.button) return
      const r = host.getBoundingClientRect()
      const x = e.clientX - r.left
      const y = e.clientY - r.top
      const b = s.bodies.find((b) => b.im && b.el.contains(e.target as Node))
      s.calm = 0
      if (b) {
        e.preventDefault()
        s.held = b
        s.gx = (x - b.x) * b.c + (y - b.y) * b.s
        s.gy = (y - b.y) * b.c - (x - b.x) * b.s
        b.el.setPointerCapture(e.pointerId)
      } else if (!pinSelector || !(e.target as Element).closest(pinSelector)) {
        s.cx = x
        s.cy = y
        // a thump on the floor makes the heap jump
        for (const b of s.bodies) if (b.im) {
          const near = clamp(1.4 - Math.abs(b.x - x) / 300, 0.15, 1)
          b.vy -= rand(500, 900) * near
          b.vx += rand(-120, 120)
          b.va += rand(-5, 5)
        }
      }
      wake()
    }
    const up = () => {
      if (s.held) s.calm = 0
      s.held = null
      wake()
    }
    host.addEventListener('pointerdown', down)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      host.removeEventListener('pointerdown', down)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
  }, [enabled, pinSelector])

  return (
    <AnticHost canvasRef={ref} className={className} style={{ userSelect: on ? 'none' : undefined, ...style }}>
      <div
        ref={page}
        onClick={(e) => {
          if (on || !enabled || (pinSelector && (e.target as Element).closest(pinSelector))) return
          toggle(true)
        }}
        style={{ ...(on && { position: 'relative', zIndex: 1 }), height: '100%', boxSizing: 'border-box', cursor: enabled && !on ? 'pointer' : undefined }}
      >
        {children}
      </div>
      <div ref={layer} aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} />
      {on && (
        <button
          type="button"
          onClick={() => toggle(false)}
          style={{ position: 'absolute', top: 10, right: 10, zIndex: 2, font: '600 13px system-ui,sans-serif', padding: '7px 12px', borderRadius: 9, border: '1px solid #8886', background: '#8882', color: 'inherit', cursor: 'pointer' }}
        >
          {resetLabel}
        </button>
      )}
    </AnticHost>
  )
}
