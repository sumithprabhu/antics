import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { Customise } from './Customise'
import { withProps } from './controls'
import { MOMENTS, PLACES } from './moments'
import { ANTICS, BEST, GROUPS, bySlug, daysUntil, loadDetail, related, search, type Antic } from './registry'
import { INSTALL, ON_NPM } from './release'
import { pick, useTaste, type TasteState } from './taste'
import { useTweaks } from './tweak'
import { AnticCard, Badges, Code, Heart, LogoLoader, MiniCard, Preview, Tags, TopBar } from './ui'

/** Rows shown at first, and added each time you reach the bottom. */
const ROWS = 5
/** One turn of the logo between batches, so the page has an end you can feel. */
const LOAD_MS = 900
/** The "Best of" tab stops here: past this it is just the whole list again. With the help card that is 24, which fills its rows. */
const BEST_COUNT = 23

/* ---------- browse ---------- */

function when(a: Antic): string {
  const d = daysUntil(a)
  if (!a.season || d >= 400) return 'Any time of year'
  // drop the small print in brackets: the component page has it
  const label = a.season.label.replace(/ *\(.*?\)/g, '')
  if (!d) return `On now: ${label}`
  return `${label}, ${d === 1 ? 'tomorrow' : d < 14 ? `in ${d} days` : d < 60 ? `in ${Math.round(d / 7)} weeks` : `in ${Math.round(d / 30)} months`}`
}

/** How far down each visited page was, so Back returns to the same spot. */
const places = new Map<string, { rows: number; y: number }>()

function Grid({ items, state, note, help }: { items: Antic[]; state: TasteState; note?: (a: Antic) => string | undefined; help?: boolean }) {
  const { key } = useLocation()
  const [rows, setRows] = useState(() => places.get(key)?.rows ?? ROWS)
  const [cols, setCols] = useState(3)
  const grid = useRef<HTMLDivElement>(null)
  const end = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const el = grid.current!
    const count = () => setCols(getComputedStyle(el).gridTemplateColumns.split(' ').length)
    count()
    const ro = new ResizeObserver(count)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // whole rows only: the help card takes one place, and just the very last row may be short
  const room = rows * cols
  const withHelp = help && items.length > 6
  const more = items.length + (withHelp ? 1 : 0) > room
  const cards = items
    .slice(0, withHelp ? room - 1 : room)
    .map((a) => <AnticCard key={a.slug} antic={a} note={note?.(a)} kept={state.taste.kept.includes(a.slug)} onKeep={() => state.flip('kept', a.slug)} />)
  if (withHelp) {
    cards.splice(
      6,
      0,
      <Link key="help" to="/discover/help" className="help-card">
        <b>Not sure what you need?</b>
        <span>Tell us the moment and where it goes, and we will find it.</span>
        <span className="btn primary">Help me choose</span>
      </Link>,
    )
  }

  useEffect(() => {
    places.set(key, { y: 0, ...places.get(key), rows })
    if (!more) return
    // nothing loads until you are at the very bottom: the logo turns once there, then the next rows come
    let timer: ReturnType<typeof setTimeout>
    const io = new IntersectionObserver((entries) => {
      clearTimeout(timer)
      if (entries[entries.length - 1].isIntersecting) timer = setTimeout(() => setRows((n) => n + ROWS), LOAD_MS)
    })
    io.observe(end.current!)
    return () => {
      clearTimeout(timer)
      io.disconnect()
    }
  }, [rows, cols, more, key])

  return (
    <>
      <div className="agrid" ref={grid}>
        {cards}
      </div>
      {more && (
        <div ref={end} className="load-more">
          <LogoLoader />
        </div>
      )}
    </>
  )
}

/** Everything, A to Z, as plain text: quick to scan however long it gets. */
function All() {
  const letters = new Map<string, Antic[]>()
  for (const a of ANTICS) {
    const key = /[a-z]/i.test(a.title[0]) ? a.title[0].toUpperCase() : '#'
    letters.set(key, [...(letters.get(key) ?? []), a])
  }
  return (
    <div className="az">
      {[...letters].map(([letter, items]) => (
        <section key={letter}>
          <h2>{letter}</h2>
          {items.map((a) => (
            <Link key={a.slug} to={`/discover/${a.slug}`}>
              {a.title}
            </Link>
          ))}
        </section>
      ))}
    </div>
  )
}

function Help({ state }: { state: TasteState }) {
  const { taste, flip } = state
  const { moments, places } = taste
  // hearts count from the next visit or answer, so liking a card does not shuffle the page under the cursor
  const { fits, close } = useMemo(() => pick(taste), [moments, places])
  const why = new Map([...fits, ...close].map((r) => [r.antic.slug, r.why]))
  const note = (a: Antic) => why.get(a.slug)
  const answered = moments.length + places.length > 0
  const key = [...moments, ...places].join()
  return (
    <>
      <section className="ask">
        <h2 id="ask-m">What is the moment?</h2>
        <div role="group" aria-labelledby="ask-m">
          {MOMENTS.map((m) => (
            <button type="button" key={m.id} aria-pressed={moments.includes(m.id)} onClick={() => flip('moments', m.id)}>
              {m.title}
            </button>
          ))}
        </div>
        <h2 id="ask-p">Where does it go?</h2>
        <div role="group" aria-labelledby="ask-p">
          {PLACES.map((p) => (
            <button type="button" key={p.id} aria-pressed={places.includes(p.id)} onClick={() => flip('places', p.id)}>
              {p.title}
            </button>
          ))}
        </div>
        <p>Tap any that fit. Your answers stay in this browser. Likes are counted, without your name.</p>
      </section>
      {answered && (
        <>
          <h2 className="ask-head">{fits.length ? `${fits.length} that fit${fits.length === 1 ? 's' : ''}` : 'Nothing fits both yet. These come close.'}</h2>
          {fits.length > 0 && <Grid key={key} items={fits.map((r) => r.antic)} state={state} note={note} />}
        </>
      )}
      {close.length > 0 && (!answered || fits.length < 6) && (
        <>
          {(!answered || fits.length > 0) && <h2 className="ask-head">{answered ? 'Close to it' : 'Because of what you liked'}</h2>}
          <Grid key={`close${key}`} items={close.map((r) => r.antic)} state={state} note={note} />
        </>
      )}
    </>
  )
}

/** What you hearted, newest first. Taking a heart back leaves the card until you return. */
function Liked({ state }: { state: TasteState }) {
  const [items] = useState(() => state.taste.kept.map((slug) => bySlug.get(slug)!).reverse())
  if (!items.length) return <p className="empty">Nothing here yet. Tap the heart on a component and it is kept here.</p>
  return <Grid items={items} state={state} />
}

export type Tab = 'best' | 'all' | 'help' | 'liked'

function Browse({ tab, moment, tag, state }: { tab: Tab; moment?: string; tag?: string; state: TasteState }) {
  const [params, setParams] = useSearchParams()
  // typed text lives here and is copied to the URL: reading it back from there loses letters when typing fast
  const [q, setQ] = useState(params.get('q') ?? '')
  const clear = () => setQ('')
  const group = GROUPS.find((g) => g.id === moment)
  const found = useMemo(() => (q.trim() ? search(q) : []), [q])
  const name = group?.title ?? (tag ? `#${tag}` : tab === 'all' ? 'All components' : tab === 'help' ? 'Help me choose' : tab === 'liked' ? 'Liked' : 'Discover')
  useEffect(() => {
    document.title = `${name} · antics`
  }, [name])

  // come back to where you were; a new page starts at the top
  const { key } = useLocation()
  useEffect(() => {
    const y = places.get(key)?.y ?? 0
    const raf = requestAnimationFrame(() => window.scrollTo({ top: y, behavior: 'instant' }))
    return () => cancelAnimationFrame(raf)
  }, [])
  useEffect(() => {
    const save = () => places.set(key, { rows: ROWS, ...places.get(key), y: window.scrollY })
    window.addEventListener('scroll', save, { passive: true })
    return () => window.removeEventListener('scroll', save)
  }, [key])

  // on a phone the tab row scrolls: bring the current one into sight
  const tabs = useRef<HTMLElement>(null)
  useEffect(() => {
    const on = tabs.current?.querySelector<HTMLElement>('.active')
    if (on) tabs.current!.scrollLeft = on.offsetLeft - tabs.current!.offsetLeft - 40
  }, [])

  const body = () => {
    if (q.trim()) {
      return found.length ? (
        <Grid key={q} items={found} state={state} />
      ) : (
        <p className="empty">
          Nothing matches “{q}”. Try a moment like <b>loading</b>, <b>404</b> or <b>diwali</b>, or let us <Link to="/discover/help" onClick={clear}>help you choose</Link>.
        </p>
      )
    }
    if (tag) {
      return (
        <>
          <p className="tag-line">
            Tagged <b>#{tag}</b>. <Link to="/discover">Clear</Link>
          </p>
          <Grid key={tag} items={BEST.filter((a) => a.tags.includes(tag))} state={state} />
        </>
      )
    }
    if (tab === 'all') return <All />
    if (tab === 'help') return <Help state={state} />
    if (tab === 'liked') return <Liked state={state} />
    if (group) return <Grid key={group.id} items={group.items} state={state} note={group.id === 'season' ? when : undefined} help />
    return <Grid key="best" items={BEST.slice(0, BEST_COUNT)} state={state} help />
  }

  return (
    <main className="browse">
      <div className="browse-top">
        <h1>Find a component to play with</h1>
        <input
          className="search big"
          type="search"
          placeholder="Search: snow, 404, button…"
          aria-label="Search components"
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setParams(e.target.value ? { q: e.target.value } : {}, { replace: true })
          }}
        />
      </div>
      <nav ref={tabs} className={`tabs${q.trim() ? ' off' : ''}`} onClick={clear} aria-label="Kinds of component">
        <NavLink end to="/discover">
          Best of
        </NavLink>
        {GROUPS.map((g) => (
          <NavLink key={g.id} to={`/discover/c/${g.id}`}>
            {g.title}
          </NavLink>
        ))}
        <NavLink to="/discover/all">All</NavLink>
        {(state.taste.kept.length > 0 || tab === 'liked') && <NavLink to="/discover/liked">Liked ({state.taste.kept.length})</NavLink>}
        <NavLink to="/discover/help" className="tab-help">
          Help me choose
        </NavLink>
      </nav>
      {body()}
    </main>
  )
}

/* ---------- detail ---------- */

/** The component's neighbours, as docs readers expect. Nothing else. */
function Sidebar({ antic }: { antic: Antic }) {
  const group = GROUPS.find((g) => g.id === antic.moment)!
  return (
    <aside className="sidebar">
      <details open={typeof window === 'undefined' || window.innerWidth > 880}>
        <summary>More in {group.title}</summary>
        <Link to={`/discover/c/${group.id}`} className="side-head">
          {group.title}
        </Link>
        {group.items.map((a) => (
          <NavLink key={a.slug} to={`/discover/${a.slug}`}>
            {a.title}
          </NavLink>
        ))}
      </details>
    </aside>
  )
}

function DetailLoader({ antic, state }: { antic: Antic; state: TasteState }) {
  const [detail, setDetail] = useState<Antic>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let current = true
    setFailed(false)
    loadDetail(antic).then(
      (value) => { if (current) setDetail(value) },
      () => { if (current) setFailed(true) },
    )
    return () => { current = false }
  }, [antic])
  if (detail) return <Detail antic={detail} state={state} />
  if (failed) return (
    <div className="preview-msg" role="alert">
      <p>This component page did not load. Check your connection.</p>
      <button type="button" className="copy" onClick={() => window.location.reload()}>Reload page</button>
    </div>
  )
  return <LogoLoader />
}

function Detail({ antic, state }: { antic: Antic; state: TasteState }) {
  const tweaks = useTweaks()
  const siblings = GROUPS.find((g) => g.id === antic.moment)!.items
  const i = siblings.findIndex((sibling) => sibling.slug === antic.slug)
  const prev = siblings[i - 1]
  const next = siblings[i + 1]
  const more = related(antic)
  const usage = `import { ${antic.name} } from 'antics-ui/${antic.slug}'\n\n${withProps(antic.usage, antic.name, tweaks.values)}`

  useEffect(() => {
    document.title = `${antic.title} · antics`
    window.scrollTo(0, 0)
  }, [antic])

  return (
    <article className="detail">
      <Link className="crumb" to={`/discover/c/${antic.moment}`}>
        ← {antic.momentTitle}
      </Link>
      <div className="detail-title">
        <h1>{antic.title}</h1>
        <Heart antic={antic} kept={state.taste.kept.includes(antic.slug)} onKeep={() => state.flip('kept', antic.slug)} />
      </div>
      <p className="lede small">{antic.description}</p>
      <div className="chips">
        <Badges antic={antic} />
        {antic.season && (
          <span className="chip" title={`${antic.season.from} to ${antic.season.to}`}>
            {antic.season.label}
          </span>
        )}
        <Tags tags={antic.tags} link />
      </div>

      <Preview antic={antic} tweaks={tweaks} />
      <Customise antic={antic} tweaks={tweaks} />

      <h2>Install</h2>
      <Code code={INSTALL} plain />
      {!ON_NPM && <p className="note">Straight from the GitHub release for now. Coming to npm as antics-ui; your imports will stay the same.</p>}

      <h2>Use</h2>
      <Code code={usage} />
      {antic.season && (
        <p className="note">
          Suggested window: <code>from="{antic.season.from}"</code> <code>to="{antic.season.to}"</code> ({antic.season.label}).
        </p>
      )}

      <h2>Props</h2>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Prop</th>
              <th>Type</th>
              <th>Default</th>
              <th>What it does</th>
            </tr>
          </thead>
          <tbody>
            {antic.props.map((p) => (
              <tr key={p.name}>
                <td>
                  <code>{p.name}</code>
                </td>
                <td>
                  <code className="type">{p.type}</code>
                </td>
                <td>{p.default ? <code>{p.default}</code> : <span className="muted">–</span>}</td>
                <td>{p.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>Good to know</h2>
      <ul className="notes">
        <li>
          <b>You play by:</b> {antic.interaction.join(', ')}.
        </li>
        <li>
          <b>With reduced motion:</b> {antic.reducedMotion}
        </li>
        <li>Your element keeps every click, focus and keystroke.</li>
      </ul>

      {more.length > 0 && (
        <>
          <h2>Related</h2>
          <div className="shelf-row three">
            {more.map((a) => (
              <MiniCard key={a.slug} antic={a} />
            ))}
          </div>
        </>
      )}

      <nav className="pager">
        {prev ? <Link to={`/discover/${prev.slug}`}>← {prev.title}</Link> : <span />}
        {next ? <Link to={`/discover/${next.slug}`}>{next.title} →</Link> : <span />}
      </nav>
    </article>
  )
}

export function Discover({ tab = 'best' }: { tab?: Tab }) {
  const { slug, moment, tag } = useParams()
  const state = useTaste()
  const antic = slug ? bySlug.get(slug) : undefined
  if (!slug) {
    return (
      <>
        <TopBar search={false} />
        <Browse key={`${tab}:${moment}:${tag}`} tab={tab} moment={moment} tag={tag} state={state} />
      </>
    )
  }
  return (
    <>
      <TopBar />
      {antic ? (
        <div className="shell">
          <Sidebar antic={antic} key={antic.moment} />
          <main className="content">
            <DetailLoader antic={antic} state={state} key={antic.slug} />
          </main>
        </div>
      ) : (
        <main className="browse">
          <h1>Not found</h1>
          <p className="lede small">
            There is no component called “{slug}”. <Link to="/discover/all">See all components.</Link>
          </p>
        </main>
      )}
    </>
  )
}
