import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, clamp, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'
import { hiddenText } from '../../core/canvas-text'
import { isCovered } from '../../core/press'

export interface PriceTagSlasherProps extends AnticProps {
  /** The price or plan button the tag hangs from. */
  children: ReactNode
  /** The old price, printed on the paper side. */
  was: string
  /** The sale price, printed on the back. */
  now: string
  /** Small print above the sale price. Default "SALE". */
  label?: string
  /** Where the string is tied along the bottom edge, 0 (left) to 1 (right). Default 0.8. */
  anchor?: number
  /** Paper colour. */
  paper?: string
  /** Colour of the slash and of the sale side. */
  sale?: string
  /** Called when the tag flips, with `true` when it now shows the sale price. */
  onSlash?: (onSale: boolean) => void
  className?: string
  style?: CSSProperties
}

const SIDE = 80 // canvas reach left and right of the element
const DROP = 96 // and below it
const L = 17 // string length, pivot to the punched hole
const HW = 28 // half the tag's width
const TOP = L - 7 // tag top and bottom, measured from the pivot
const BOT = TOP + 60

/**
 * A paper price tag dangles on a string from whatever you wrap. Swipe across
 * it to slash the old price in red: the tag swings from the blow and flips
 * over to show the sale price. Swipe again to flip it back.
 */
export function PriceTagSlasher({
  children,
  was,
  now,
  label = 'SALE',
  anchor = 0.8,
  paper = '#f4e7c5',
  sale = '#e63946',
  onSlash,
  className,
  style,
  ...schedule
}: PriceTagSlasherProps) {
  const enabled = useEnabled(schedule)
  const s = useRef({
    a: 0.34, // swing angle; starts off-centre so it sways into view
    va: 0,
    px: 0, // pivot, in canvas px
    py: 0,
    lx: 0, // the pointer in the tag's own tilted frame
    ly: 0,
    on: false, // a stroke is being drawn
    x1: 0,
    y1: 0,
    x2: 0,
    y2: 0,
    wait: 0, // beat between the slash landing and the flip
    onSale: false,
    flip: 0, // 0 paper side, 1 sale side
    tap: false, // a press waiting for the next frame
    qx: -1e4, // pointer at the last frame
    qy: 0,
    scroll: 0,
  }).current

  /** Put a canvas point into the tag's frame; is it on (or just beside) the tag? */
  const over = (x: number, y: number) => {
    const dx = x - s.px
    const dy = y - s.py
    const c = Math.cos(s.a)
    const k = Math.sin(s.a)
    s.lx = dx * c + dy * k
    s.ly = dy * c - dx * k
    return Math.abs(s.lx) < HW + 10 && s.ly > TOP - 6 && s.ly < BOT + 10
  }

  const draw = ({ ctx, w, h, dt, pointer, reduced }: Frame) => {
    ctx.clearRect(0, 0, w, h)
    if (w <= SIDE * 2) return false
    s.px = SIDE + (w - SIDE * 2) * clamp(anchor, 0, 1)
    s.py = h - DROP - 1
    if (reduced) s.a = s.va = 0

    const settled = s.flip === +s.onSale && s.wait <= 0
    const press = s.tap
    s.tap = false
    const commit = () => {
      s.on = false
      s.wait = reduced ? 1e-3 : 0.26
    }

    // Walk the path since the last frame: a fast swipe crosses the whole tag between two of them.
    const fast = Math.hypot(pointer.vx, pointer.vy) > 280
    const steps = s.qx < -1e3 ? 1 : clamp(Math.ceil(Math.hypot(pointer.x - s.qx, pointer.y - s.qy) / 6), 1, 80)
    let inside = false
    let hits = 0
    for (let k = 1; k <= steps; k++) {
      inside = over(pointer.x + (s.qx - pointer.x) * (1 - k / steps), pointer.y + (s.qy - pointer.y) * (1 - k / steps))
      if (inside) hits++
      if (!settled || s.wait > 0) continue
      if (inside && fast) {
        const cx = clamp(s.lx, -HW - 4, HW + 4)
        const cy = clamp(s.ly, TOP + 12, BOT + 2)
        if (!s.on) {
          s.on = true
          s.x1 = cx
          s.y1 = cy
        }
        s.x2 = cx
        s.y2 = cy
      } else if (s.on) {
        // the swipe has left the tag: long enough to count as a slash?
        if (Math.hypot(s.x2 - s.x1, s.y2 - s.y1) > 20) commit()
        else s.on = false
      }
    }
    s.qx = pointer.x
    s.qy = pointer.y
    if (press && inside && settled && !s.on && s.wait <= 0) {
      // a plain tap or click slashes too
      s.x1 = -20
      s.y1 = TOP + 44
      s.x2 = 20
      s.y2 = TOP + 24
      s.va += 1.2
      commit()
    }
    if (s.wait > 0 && ((s.wait -= dt) <= 0 || reduced)) {
      s.wait = 0
      s.onSale = !s.onSale
      onSlash?.(s.onSale)
    }
    const goal = +s.onSale
    const turn = reduced ? 1 : dt / 0.42
    s.flip = goal ? Math.min(1, s.flip + turn) : Math.max(0, s.flip - turn)

    if (!reduced) {
      // anything passing through knocks it; then it is just a pendulum
      s.va += (clamp(pointer.vx, -5000, 5000) * 0.03 * dt * hits) / steps
      s.va += (-30 * Math.sin(s.a) - 2.2 * s.va) * dt
      s.a = clamp(s.a + s.va * dt, -1.25, 1.25)
    }

    const front = s.flip < 0.5
    ctx.save()
    ctx.translate(s.px, s.py)
    ctx.rotate(s.a)
    ctx.strokeStyle = 'rgba(196,202,214,.85)'
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(0, L)
    ctx.stroke()
    ctx.scale(Math.max(0.05, Math.abs(Math.cos(s.flip * Math.PI))), 1)

    ctx.beginPath()
    ctx.moveTo(-HW + 10, TOP)
    ctx.lineTo(HW - 10, TOP)
    ctx.lineTo(HW, TOP + 10)
    ctx.lineTo(HW, BOT)
    ctx.lineTo(-HW, BOT)
    ctx.lineTo(-HW, TOP + 10)
    ctx.closePath()
    ctx.moveTo(3, L)
    ctx.arc(0, L, 3, 0, 7)
    ctx.fillStyle = front ? paper : sale
    ctx.fill('evenodd')
    ctx.strokeStyle = 'rgba(40,30,20,.25)'
    ctx.lineWidth = 1
    ctx.stroke()

    ctx.textAlign = 'center'
    ctx.fillStyle = front ? '#3b2f20' : '#fff'
    if (!front) {
      ctx.font = '700 9px system-ui,sans-serif'
      ctx.fillText(label, 0, TOP + 25, HW * 2 - 10)
    }
    ctx.font = `800 ${front ? 17 : 19}px system-ui,sans-serif`
    ctx.fillText(front ? was : now, 0, TOP + (front ? 40 : 46), HW * 2 - 10)

    // the slash stays on the paper side while the sale is on
    if (s.on || s.wait > 0 || (front && s.onSale)) {
      ctx.strokeStyle = front ? sale : '#fff'
      ctx.lineWidth = 3.6
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(s.x1, s.y1)
      ctx.lineTo(s.x2, s.y2)
      ctx.stroke()
    }
    ctx.restore()

    return !reduced && (s.on || s.wait > 0 || s.flip !== goal || Math.abs(s.a) > 0.002 || Math.abs(s.va) > 0.01)
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)

  useEffect(() => {
    if (!enabled) return
    s.scroll = window.scrollY
    // scrolling sets it swinging
    const onScroll = () => {
      s.va += clamp((window.scrollY - s.scroll) * 0.04, -2.5, 2.5)
      s.scroll = window.scrollY
      wake()
    }
    // a press on the tag should not start a text selection or a page scroll
    const guard = (e: MouseEvent | TouchEvent) => {
      if (isCovered(e, ref.current)) return
      const c = ref.current
      const p = 'touches' in e ? e.touches[0] : e
      if (!c || !p) return
      const r = c.getBoundingClientRect()
      if (over(p.clientX - r.left, p.clientY - r.top)) e.preventDefault()
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    const press = (e: PointerEvent) => {
      if (isCovered(e, ref.current)) return
      // a link or button under the tag keeps its click to itself
      if (!e.button && !(e.target as Element).closest?.('a,button,input,select,textarea,label,summary,[role=button],[contenteditable]')) s.tap = true
    }
    window.addEventListener('pointerdown', press)
    window.addEventListener('mousedown', guard)
    window.addEventListener('touchstart', guard, { passive: false })
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('pointerdown', press)
      window.removeEventListener('mousedown', guard)
      window.removeEventListener('touchstart', guard)
    }
  }, [enabled])

  return (
    <AnticHost canvasRef={ref} bleed={[0, SIDE, DROP, SIDE]} className={className} style={{ display: 'inline-block', ...style }}>
      {children}
      {enabled && <span style={hiddenText}>Was {was}. Now {now}. {label}</span>}
    </AnticHost>
  )
}
