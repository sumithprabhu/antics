// Which props get a control on the component page, and what kind.
import type { Antic } from './registry'

export type Control = { name: string; label: string; help: string; initial: unknown } & (
  | { kind: 'color' }
  | { kind: 'colors'; fixed: boolean }
  | { kind: 'range'; min: number; max: number; step: number }
  | { kind: 'toggle' }
  | { kind: 'choice'; options: (string | number)[] }
  | { kind: 'text' }
  | { kind: 'texts' }
)

/** Props that carry the app's own state or wiring. The demo drives these. */
const SKIP = new Set(
  'active from to className style open value done online loading checked stuck pinned stamped caughtUp unlocked on days results total position progress calls rooms target start trigger resetKey spin cheer growth energy pebbles years since day defaultOpen defaultLit revealed names lines status retryAfter resetAt storageKey selector surfaces targets origin cells poles floats variable fgVariable sequence href zIndex autoRetry was now intro fit seed'.split(
    ' ',
  ),
)

/** A few of those names mean something else, and worth changing, elsewhere. */
const KEEP: Record<string, string[]> = {
  'advent-door-grid': ['days'],
  'price-tag-slasher': ['was', 'now'],
  'hidden-item-hunt': ['seed'],
}

/** Slider limits for the first components. Newer ones carry theirs as `range` in meta.ts. */
const RANGE: Record<string, Record<string, [number, number, number?]>> = {
  '404-digit-breakout': { height: [150, 280] },
  '404-fridge-magnets': { size: [16, 44] },
  'candle-burn-session': { minutes: [1, 60], height: [20, 70], blow: [200, 2000, 50] },
  'upload-marble-jar': { size: [60, 160], capacity: [4, 40] },
  'wait-putt-strip': { height: [4, 20] },
  'weekly-dots-constellation': { height: [50, 140] },
  'wipe-foggy-pane': { density: [0.3, 1, 0.02], brush: [8, 50], refog: [1, 20], radius: [0, 40] },
  'caught-up-sunrise-line': { at: [0, 1, 0.01], size: [12, 50] },
  'clover-patch-hunt': { height: [10, 32], rehide: [0, 15] },
  'colour-word-flood': { radius: [0, 40] },
  'comet-dust-trail': { density: [2, 40], gravity: [0, 2400, 50], size: [0.5, 3, 0.1] },
  'coming-soon-curtain-tug': { blur: [0, 14] },
  'cork-pop-button': { charge: [0.3, 3, 0.1], reach: [80, 260, 5] },
  'countdown-fuse-spark': { height: [60, 140] },
  'advent-door-grid': { days: [6, 31], columns: [3, 8] },
  'counter-odometer-roll': { milestone: [0, 500, 10], digits: [1, 8] },
  'crt-scanline-mode': { lineSize: [2, 8], strength: [0.1, 1, 0.05], radius: [0, 40] },
  'daisy-petal-decider': { petals: [2, 16], size: [18, 50], regrow: [0, 10] },
  'desk-plant-growth': { maxLeaves: [3, 16], inset: [20, 200], size: [0.6, 1.8, 0.1] },
  'diya-row-ledge': { count: [1, 12], startLit: [0, 12], glow: [0, 1, 0.05] },
  'domino-topple-text': { lean: [25, 85], hold: [300, 5000, 100], speed: [0.3, 2.5, 0.1] },
  'dungeon-map-sitemap': { radius: [0, 40] },
  'falling-deleted-letters': { drop: [16, 90], max: [5, 80] },
  'firecracker-string-pop': { count: [4, 26] },
  'agent-ant-trail': { height: [70, 150] },
  'firefly-cup-gather': { count: [1, 40], spread: [30, 130], glow: [6, 32] },
  'flashlight-reveal-panel': { radius: [40, 200], dim: [0.4, 1, 0.01] },
  'flytrap-snap-corner': { size: [0.6, 1.8, 0.1] },
  'form-stamp-approved': { size: [12, 36] },
  'googly-eyes-avatar': { size: [0.06, 0.28, 0.01] },
  'googly-eyes-sticker': { size: [6, 26], reach: [0, 80] },
  'grid-snake-game': { speed: [3, 16], radius: [0, 12] },
  'hidden-item-hunt': { count: [1, 10], seed: [1, 30] },
  'holi-typing-puffs': { maxDust: [2, 16], inset: [0, 30] },
  'idle-vine-growth': { idleAfter: [1, 12], speed: [10, 200, 5], radius: [0, 40] },
  'anniversary-tree-rings': { size: [60, 220] },
  'iron-filings-field': { spacing: [14, 44], length: [0.4, 2, 0.1] },
  'jack-o-lantern-carver': { size: [70, 180], at: [0.1, 0.9, 0.01] },
  'jelly-press-button': { squish: [0, 2, 0.1], wobble: [0.1, 2, 0.1] },
  'kash-grass-footer': { density: [2, 20], height: [24, 70], breeze: [0, 1, 0.05] },
  'khom-loi-release': { fillTime: [0.4, 4, 0.1], size: [0.6, 1.8, 0.1] },
  'lanyard-id-badge': { length: [40, 170], width: [130, 220], shine: [0, 1, 0.05] },
  'leaf-pile-dive': { count: [20, 200, 5], depth: [16, 80], drift: [0, 20] },
  'aurora-ribbon-header': { headroom: [50, 140], intensity: [0.1, 1, 0.05] },
  'lotus-breath-bloom': { at: [0.1, 0.9, 0.01], inhale: [1, 8, 0.5], exhale: [1, 10, 0.5], glow: [0, 1, 0.05] },
  'maintenance-flap-board': { cells: [6, 14], size: [16, 40] },
  'maintenance-pipe-puzzle': { cols: [3, 8], rows: [2, 5], cell: [30, 60] },
  'navbar-icicle-row': { count: [4, 40], length: [16, 80], grow: [2, 40], drop: [50, 140] },
  'navbar-pet-creature': { size: [16, 40] },
  'navbar-string-lights': { sag: [6, 50], swag: [80, 260, 5], bulb: [0.6, 2, 0.1] },
  'nineties-homepage-mode': { visitors: [1, 99999] },
  'offline-paper-plane': { height: [100, 220] },
  'beach-ball-bounce': { size: [18, 64], height: [110, 220] },
  'oonjal-swing-badge': { at: [0.15, 0.85, 0.01], length: [36, 100] },
  'patang-firki-tether': { reach: [120, 260, 5] },
  'page-barrel-roll': { duration: [300, 3000, 50] },
  'peel-sticker-card': { restick: [0, 10], radius: [0, 50], lift: [0, 60] },
  'pin-item-thumbtack': { position: [0.05, 0.95, 0.01], inset: [6, 24] },
  'pinwheel-spin-corner': { size: [10, 40] },
  'plucked-rope-text': { tension: [0.3, 3, 0.1], damping: [0.3, 3, 0.1] },
  'pointer-chaser-critter': { size: [6, 24], gap: [16, 90] },
  'bird-perch-navbar': { count: [1, 8], scare: [200, 2000, 50], size: [0.7, 1.8, 0.1], headroom: [50, 130] },
  'praise-sticker-slap': { size: [40, 110] },
  'price-tag-slasher': { anchor: [0.1, 0.9, 0.01] },
  'pride-flag-cloth': { offset: [10, 200], breeze: [0, 2, 0.1] },
  'progress-rib-stream': { height: [8, 32], speed: [0, 160, 5], maxBoats: [1, 12] },
  'progress-track-runner': { height: [5, 24] },
  'queue-line-shuffle': { maxDots: [3, 40], size: [8, 26] },
  'rage-click-soother': { clicks: [2, 8], within: [500, 4000, 100], duration: [1500, 15000, 500] },
  'rare-badge-holo-tilt': { radius: [0, 80] },
  'receipt-printer-roll': { width: [120, 220], dismissAfter: [0, 10000, 500] },
  'ripple-pond-click': { strength: [0, 2, 0.1] },
  'route-bar-comet': { height: [2, 12], reach: [20, 220, 5] },
  'sakura-petal-catch': { rate: [0.3, 6, 0.1], goal: [3, 24], size: [0.6, 2, 0.1] },
  'scratch-card-reveal': { threshold: [0.2, 1, 0.05], brush: [6, 40], radius: [0, 40] },
  'scroll-wind-sway': { strength: [0, 3, 0.1], maxAngle: [4, 45] },
  'shy-ghost-peek': { count: [1, 4], reach: [40, 120], radius: [0, 40] },
  'skeleton-string-pluck': { thickness: [4, 24], gap: [4, 32] },
  'skipping-stone-flick': { height: [36, 100], radius: [0, 40] },
  'sloshing-liquid-slider': { height: [22, 64] },
  'snow-pile': { density: [2, 60], maxDepth: [6, 40], maxBall: [14, 40] },
  'bud-bloom-checkbox': { size: [6, 18] },
  'spinner-flick-wheel': { size: [24, 120], thickness: [2, 16], speed: [0.2, 4, 0.1] },
  'spinner-pendulum-row': { size: [70, 220], balls: [3, 7], speed: [0.4, 2.5, 0.1] },
  'star-river-link': { hold: [1, 15], count: [3, 60] },
  'storm-cloud-drag': { size: [0.6, 1.8, 0.1] },
  'strikethrough-pen-stroke': { thickness: [1, 8, 0.5] },
  'test-dot-matrix': { columns: [6, 30], size: [5, 20], gap: [1, 14] },
  'tests-green-stadium-wave': { height: [2, 40], speed: [0.3, 3, 0.1] },
  'thinking-verb-reel': { interval: [800, 8000, 100] },
  'top-of-hour-cuckoo': { strikes: [1, 12] },
  'tuho-arrow-pot': { goal: [1, 8] },
}

/** Real starting palettes for the props whose docs describe them in words. */
const PALETTE: Record<string, string> = {
  '404-digit-breakout': '#ff6b6b #ff9f5a #ffd166 #5ad4a6 #5cc8f5',
  '404-fridge-magnets': '#ff6b6b #ffd166 #5ad4a6 #5cc8f5 #b9a1ff #ff9f5a',
  'aurora-ribbon-header': '#4df0a0 #45c8f0 #a878f5',
  'beach-ball-bounce': '#ff5d5d #ffffff #ffd23f #ffffff #3fa7ff #ffffff',
  'bird-perch-navbar': '#c98b5a #7fb0d8 #d9785a #a9b86e',
  'bud-bloom-checkbox': '#ff8fb1 #ffd166 #c79bff #7fd6ff #ff9f6b #f47fd0',
  'caught-up-sunrise-line': '#ff9ec4 #ffd166 #ff6a3d',
  'comet-dust-trail': '#ffc857 #ff8a5b #f25f8c #7cc6fe',
  'confetti-lands-on-ui': '#ff5d73 #ffb020 #ffd95a #2ed3a1 #4aa8ff #b388ff',
  'holi-typing-puffs': '#ff3f8e #ffb81f #25d0a2 #4b8dff #b267ff',
  'leaf-pile-dive': '#e4572e #f29e38 #c9412a #f3c13a #a8522a #d9772b',
  'navbar-string-lights': '#ff5f57 #ffc94a #56d68b #4fa8ff #d98bff',
  'oonjal-swing-badge': '#ff9f1c #ffd23f #fff4e0',
  'papel-picado-header': '#ff3d8b #ff9a1f #19c2c9 #a56bf0 #ffd23f #3ecf6e',
  'pinwheel-spin-corner': '#ff6b6b #ffd166 #4ecdc4 #6c8cff',
  'rare-badge-holo-tilt': '#6ef3ff #ff7ad9 #ffe66d',
  'upload-marble-jar': '#6ea8fe #ffb454 #ff7a90 #7fe0c3 #c79bff',
}

const COLOR = /^(#[\da-f]{3,8}|rgba?\(.*\)|currentColor)$/i
/** Plain words for the names that would puzzle someone who has not read the docs. */
const LABEL: Record<string, string> = { at: 'Position along the edge', ink: 'Ink colour', org: 'Company', was: 'Old price', now: 'New price', you: 'Your colour' }
const words = (name: string) => LABEL[name] ?? name.replace(/([A-Z])/g, ' $1').toLowerCase().replace(/color/g, 'colour').replace(/^./, (c) => c.toUpperCase())

/** Docs write defaults as code: `"#fff"`, `24`, `["a", "b"]`. Anything else is a description. */
function parse(text?: string): unknown {
  if (!text) return undefined
  try {
    return JSON.parse(/^'[^'"]*'$/.test(text) ? `"${text.slice(1, -1)}"` : text)
  } catch {
    return undefined
  }
}

export function controlsFor(antic: Antic, base: Record<string, unknown>): Control[] {
  const out: Control[] = []
  for (const p of antic.props) {
    if (SKIP.has(p.name) && !KEEP[antic.slug]?.includes(p.name)) continue
    if (/=>|CSSProperties/.test(p.type) || /[ /]/.test(p.name)) continue
    const initial = base[p.name] ?? parse(p.default)
    const common = { name: p.name, label: words(p.name), help: p.description, initial }
    const range = p.range ?? RANGE[antic.slug]?.[p.name]
    const options = [...p.type.matchAll(/'([^']+)'|"([^"]+)"|(-?\d+)/g)].map((m) => m[1] ?? m[2] ?? Number(m[3]))

    if (range) {
      const [min, max, step = 1] = range
      out.push({ ...common, kind: 'range', min, max, step })
    } else if (p.type === 'boolean') out.push({ ...common, kind: 'toggle', initial: initial ?? false })
    else if (options.length > 1 && p.type.includes('|')) out.push({ ...common, kind: 'choice', options })
    else if (/colors$/i.test(p.name)) {
      const list = initial ?? PALETTE[antic.slug]?.split(' ')
      if (Array.isArray(list) && list.every((c) => COLOR.test(c))) out.push({ ...common, kind: 'colors', initial: list, fixed: p.type.startsWith('[') })
    } else if (p.type === 'string' && (/colou?r$/i.test(p.name) || COLOR.test(String(parse(p.default) ?? '')))) out.push({ ...common, kind: 'color' })
    else if (/^\[string(, string)*\]$/.test(p.type) && Array.isArray(initial)) out.push({ ...common, kind: 'texts' })
    else if ((p.type === 'string' || p.type === 'ReactNode') && (typeof initial === 'string' || p.name === 'photo' || p.name === 'bandText')) {
      out.push({ ...common, kind: 'text', label: p.name === 'children' ? 'Text' : common.label })
    }
  }
  return out
}

/* ---------- code ---------- */

function literal(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(literal).join(', ')}]`
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).map(([key, item]) => `${literal(key)}:${literal(item)}`)
    return `{${entries.join(', ')}}`
  }
  const json = JSON.stringify(value)
  return typeof value === 'string' && !value.includes("'") ? `'${json.slice(1, -1).replace(/\\"/g, '"')}'` : json
}

const attr = (name: string, value: unknown) =>
  typeof value === 'string' && !/["\\\n{}]/.test(value) ? `${name}="${value}"` : `${name}={${literal(value)}}`

/** The usage example with the changed props written into its opening tag. */
export function withProps(usage: string, name: string, values: Record<string, unknown>): string {
  const { children, ...props } = values
  const keys = Object.keys(props)
  const open = usage.search(new RegExp(`<${name}\\b`))
  if (open < 0 || (!keys.length && children === undefined)) return usage
  const attrs: string[] = []
  let i = open + name.length + 1
  let start = -1
  let depth = 0
  let quote = ''
  const flush = () => {
    if (start >= 0) attrs.push(usage.slice(start, i))
    start = -1
  }
  for (; i < usage.length; i++) {
    const c = usage[i]
    if (quote) {
      if (c === quote) quote = ''
    } else if (/["'`]/.test(c)) quote = c
    else if (c === '{') depth++
    else if (c === '}') depth--
    else if (!depth && (c === '>' || (c === '/' && usage[i + 1] === '>'))) break
    else if (!depth && /\s/.test(c)) {
      flush()
      continue
    }
    if (start < 0) start = i
  }
  flush()
  const left = [...keys]
  const merged = attrs.map((a) => {
    const key = a.split('=')[0]
    const at = left.indexOf(key)
    return at < 0 ? a : attr(key, props[left.splice(at, 1)[0]])
  })
  merged.push(...left.map((k) => attr(k, props[k])))
  const closes = usage[i] === '/'
  const pad = usage.slice(usage.lastIndexOf('\n', open) + 1, open).match(/^\s*/)![0]
  const long = merged.join(' ').length + pad.length > 70
  const tag = long ? `<${name}\n${merged.map((m) => `${pad}  ${m}\n`).join('')}${pad}` : `<${name}${merged.length ? ' ' : ''}${merged.join(' ')}${closes ? ' ' : ''}`
  let rest = usage.slice(i)
  if (children !== undefined && !closes) {
    const end = rest.indexOf(`</${name}>`)
    const text = String(children)
    if (end > 0) rest = `>${/[<>{}]/.test(text) ? `{${JSON.stringify(text)}}` : text}${rest.slice(end)}`
  }
  return usage.slice(0, open) + tag + rest
}
