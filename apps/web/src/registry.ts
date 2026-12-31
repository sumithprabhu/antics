// Everything the site knows about components comes from their own folders:
// meta.ts (docs) and demo.tsx (live preview).
import type { ComponentType } from 'react'
import { inWindow } from '../../../packages/antics/src/core'
import type { AnticMeta } from '../../../packages/antics/src/types'
import { popularity } from './likes'
import { MOMENTS, MOMENT_OF, PLACES, placesOf, star, type Moment, type Place } from './moments'

const metaModules = import.meta.glob<{ meta: AnticMeta }>('../../../packages/antics/src/components/*/meta.ts', { eager: true, query: '?catalog' })
const detailModules = import.meta.glob<{ meta: AnticMeta }>('../../../packages/antics/src/components/*/meta.ts')

/** Full documentation is requested only when its component page opens. */
export async function loadDetail(antic: Antic): Promise<Antic> {
  const path = `../../../packages/antics/src/components/${antic.slug}/meta.ts`
  const { meta } = await detailModules[path]()
  return { ...antic, ...meta }
}
const demoModules = import.meta.glob<{ default: ComponentType }>('../../../packages/antics/src/components/*/demo.tsx')

export interface Antic extends AnticMeta {
  loadDemo?: () => Promise<{ default: ComponentType }>
  moment: Moment
  momentTitle: string
  places: Place[]
  isNew: boolean
  inSeason: boolean
  /** Lower-cased text the search runs over. */
  haystack: string
}

const metas = Object.entries(metaModules).filter(([, mod]) => mod.meta?.slug)

const version = (v?: string) => (v ?? '0.1.0').split('.').map(Number)
const newer = (a?: string, b?: string) => {
  const [x, y] = [version(a), version(b)]
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}
/** The newest version any component shipped in: those are the "New" ones. */
export const LATEST = metas.map(([, m]) => m.meta.since).reduce<string | undefined>((a, b) => (newer(b, a) > 0 ? b : a), '0.1.0') ?? '0.1.0'

export const ANTICS: Antic[] = metas
  .map(([path, mod]) => {
    const meta = mod.meta
    const moment = MOMENT_OF[meta.category]
    const momentTitle = MOMENTS.find((m) => m.id === moment)!.title
    const places = meta.goes ?? placesOf(meta.slug)
    return {
      ...meta,
      loadDemo: demoModules[path.replace(/meta\.ts$/, 'demo.tsx')],
      moment,
      momentTitle,
      places,
      isNew: LATEST !== '0.1.0' && (meta.since ?? '0.1.0') === LATEST,
      inSeason: !!meta.season && inWindow(meta.season.from, meta.season.to),
      haystack: [meta.title, meta.slug, meta.tags.join(' '), momentTitle, ...places.map((p) => PLACES.find((x) => x.id === p)!.title), meta.season?.label, meta.interaction.join(' '), meta.description]
        .join(' ')
        .toLowerCase(),
    }
  })
  .sort((a, b) => a.title.localeCompare(b.title))

export const bySlug = new Map(ANTICS.map((a) => [a.slug, a]))

/** Best first: our picks, moved up by what visitors like. */
const rank = (a: Antic) => star(a.slug) + popularity(a.slug)
export const BEST = [...ANTICS].sort((a, b) => rank(b) - rank(a))

/** Days until this component's season starts: 0 while it is on, a large number if it has none. */
export function daysUntil(a: Antic): number {
  if (!a.season) return 400
  if (a.inSeason) return 0
  const now = new Date()
  const [m, d] = a.season.from.split('-').map(Number)
  const next = new Date(now.getFullYear(), m - 1, d)
  if (next < now) next.setFullYear(now.getFullYear() + 1)
  return Math.ceil((next.getTime() - now.getTime()) / 864e5)
}

export const GROUPS = MOMENTS.map((moment) => {
  const items = BEST.filter((a) => a.moment === moment.id)
  if (moment.id === 'season') items.sort((a, b) => daysUntil(a) - daysUntil(b))
  return { ...moment, items }
})

/** Days a season lasts, so a festival can go ahead of "winter". */
const length = ({ season }: Antic) => {
  const [from, to] = [season!.from, season!.to].map((d) => Date.UTC(2001, +d.slice(0, 2) - 1, +d.slice(3)) / 864e5)
  return (to - from + 365) % 365
}
/** On right now, the shortest-lived first. */
export const IN_SEASON = ANTICS.filter((a) => a.inSeason).sort((a, b) => length(a) - length(b) || star(b.slug) - star(a.slug))
export const NEW = ANTICS.filter((a) => a.isNew)

/* ---------- search ---------- */

/** 0 means no match. Every word of the query has to match something. */
export function score(a: Antic, query: string): number {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return 1
  const name = a.title.toLowerCase()
  let total = 0
  for (const w of words) {
    let s = 0
    if (name === w) s = 100
    else if (name.startsWith(w)) s = 70
    else if (name.split(/[\s-]+/).some((part) => part.startsWith(w))) s = 55
    else if (name.includes(w) || a.slug.includes(w)) s = 40
    else if (a.tags.includes(w)) s = 32
    else if (a.tags.some((t) => t.includes(w))) s = 22
    else if (a.momentTitle.toLowerCase().includes(w)) s = 14
    else if (a.haystack.includes(w)) s = 8
    if (!s) return 0
    total += s
  }
  return total + (a.inSeason ? 4 : 0) + (a.isNew ? 2 : 0)
}

export function search(query: string, list: Antic[] = ANTICS): Antic[] {
  return list
    .map((a) => ({ a, s: score(a, query) }))
    .filter((r) => r.s > 0)
    .sort((x, y) => y.s - x.s || x.a.title.localeCompare(y.a.title))
    .map((r) => r.a)
}

/** Components that share the most tags with this one, same moment breaking ties. */
export function related(a: Antic, n = 3): Antic[] {
  return ANTICS.filter((o) => o.slug !== a.slug)
    .map((o) => ({ o, s: o.tags.filter((t) => a.tags.includes(t)).length * 2 + (o.moment === a.moment ? 1 : 0) }))
    .filter((r) => r.s > 1)
    .sort((x, y) => y.s - x.s)
    .slice(0, n)
    .map((r) => r.o)
}
