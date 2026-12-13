import { useEffect, useRef, useState } from 'react'
import { ask } from './Confirm'
import StageBoard from './StageBoard'
import { hasStage, needsPrevis } from '../../../service/staging'
import { MOTION_STYLES } from '../../../service/contract'
import { fileUrl } from './edit/model'
import Hero from './Hero'
import Stage from './Stage'
import QuickBar from './AudioQuick'
import Loading from './Loading'
import { dayGroup, groupBy, WHEN, inWhen, Chips, useMore, Groups, FilterPanel } from './ShelfKit'
import { LoraPicker } from './Loras'
import { askAgent, useAgentName } from './ChatPanel'
import { CinemaChips, CinemaPicker, LookbookBox, PromptTools, useSlate } from './CraftKit'
import { SPEEDS } from '../../../service/speed'
import { FirstRenders, useFirstRenders } from './Speed'
import { BoardTools, BulkBar, LinesTable, SceneProg, ShotTable, useFilmBoard } from './FilmBoard'
import FilmDash from './FilmDash'
import FilmPlan from './FilmPlan'
import FilmBreakdown from './FilmBreakdown'
import FilmActs from './FilmActs'
import { downloadScriptInstructions } from '../scriptInstructions'
import { FILM_STATE, STATUS_COLOR, clock, estimate, first, nice, plural, ratio, src } from './filmkit'

// Projects: a short film made step by step (src/service/productions.js). The list of films, and one film as a
// six-step wizard: Idea, Story, Cast and places, Storyboard, Film it, Watch. The storyboard is the heart of it:
// every shot is a panel with a sketch, its action and its line, and the same board fills in with takes.
const P = () => window.ivstudio.productions
const STEPS = [
  ['idea', 'Idea'],
  ['story', 'Story'],
  ['cast', 'Cast and places'],
  ['board', 'Storyboard'],
  ['film', 'Film it'],
  ['watch', 'Watch']
]
const FORMATS = [
  ['16:9', 'Widescreen', 'YouTube, TV, a big screen'],
  ['9:16', 'Vertical', 'TikTok, Reels, Shorts'],
  ['1:1', 'Square', 'Feeds and posts']
]
const LENGTHS = [
  [30, '30 seconds'],
  [60, '1 minute'],
  [120, '2 minutes'],
  [300, '5 minutes']
]
// Any other length is typed in minutes beside the pills, up to 3 hours.
const MIN_MINUTES = 0.5
const MAX_MINUTES = 180
const LOOKS = [
  ['Natural', 'natural light, realistic colours, soft film grain'],
  ['Cinematic', 'anamorphic widescreen look, dramatic contrast, rich colour grade, shallow depth of field'],
  ['Vintage 16 mm', '16 mm film, heavy grain, faded warm colours, soft focus'],
  ['Noir', 'black and white, hard shadows, high contrast'],
  ['Dreamy', 'soft haze, pastel colours, glowing backlight'],
  ['Animated', 'stylised 3D animation, bright saturated colours, soft shapes']
]
const ANGLE_NAMES = { quarter: 'Turned a little', side: 'From the side', wide: 'Wider' }
const CAMERAS = ['Wide shot, static', 'Medium shot, static', 'Close-up, static', 'Wide shot, slow push in', 'Medium shot, handheld', 'Close-up, slow push in', 'Tracking shot following them', 'Over the shoulder']
const EXAMPLE = `Title: One More Try

INT. POTTERY STUDIO - DAY

Rain taps the skylight. TESS, clay to the elbows, lifts a finished bowl off the wheel and turns it in the light.

TESS
(to herself)
That's the one.

She sets it on a shelf crowded with a dozen almost identical bowls, and laughs.

EXT. STREET OUTSIDE THE STUDIO - DAY

Tess runs through the rain to her car, the bowl wrapped in a towel against her chest.

TESS
Don't you dare break.
`
// a film's length in words: whole minutes by name ("12 minutes", "180 minutes"), the rest as m:ss
const lengthWords = (s) => (s % 60 === 0 ? `${s / 60} minute${s === 60 ? '' : 's'}` : clock(s))

// faces for characters: their own picture, or the ready-made catalogue's
function useFaces() {
  const [ready, setReady] = useState([])
  useEffect(() => {
    window.ivstudio.characters.catalog().then(setReady, () => {})
  }, [])
  return (ch) => ch && (ch.picture || ready.find((r) => r.id === ch.id)?.picture)
}

// ---------- the list ----------
// Where a film is: the wizard's steps, gathered into four stages for the filter.
const STAGES = [
  ['writing', 'Writing', ['idea', 'story']],
  ['planning', 'Planning', ['cast', 'board']],
  ['filming', 'Filming', ['film']],
  ['done', 'Watching', ['watch']]
]
const SORT_FILMS = [
  ['new', 'Newest'],
  ['old', 'Oldest'],
  ['name', 'Name'],
  ['shots', 'Most shots']
]

export function ProjectsList({ notify, openProject, openStoryMap }) {
  const [items, setItems] = useState(null)
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const agent = useAgentName()
  const [stage, setStage] = useState('all')
  const [period, setPeriod] = useState('any')
  const [shape, setShape] = useState('all')
  const [sort, setSort] = useState('new')
  // the slate: a table of every film for running many at once, with selection and bulk actions
  const [view, setView] = useState(() => {
    try {
      return localStorage.getItem('iv.filmsView') === 'table' ? 'table' : 'cards'
    } catch {
      return 'cards'
    }
  })
  const pickView = (v) => {
    setView(v)
    try {
      localStorage.setItem('iv.filmsView', v)
    } catch {}
  }
  const [sel, setSel] = useState(() => new Set())
  const [progress, setProgress] = useState({})
  const [colSort, setColSort] = useState({ key: 'updated', dir: -1 })
  const load = () => P().list().then(setItems, (err) => (notify(err.message), setItems([])))
  useEffect(() => {
    load()
  }, [])
  async function create() {
    setBusy(true)
    try {
      const p = await P().create({ name: 'Untitled film', aspect: '16:9', targetSeconds: 60 })
      openProject(p.id)
    } catch (err) {
      notify(err.message)
      setBusy(false)
    }
  }
  const label = Object.fromEntries(STEPS)
  const all = items || []
  const now = Date.now()
  const stageOf = (p) => STAGES.find(([, , steps]) => steps.includes(p.step || 'idea'))?.[0] || 'writing'
  const tests = {
    stage: (p) => stage === 'all' || stageOf(p) === stage,
    period: (p) => inWhen(period, p.updatedAt, now),
    shape: (p) => shape === 'all' || p.aspect === shape,
    q: (p) => !q.trim() || `${p.name} ${p.logline || ''}`.toLowerCase().includes(q.trim().toLowerCase())
  }
  const passing = (except) => all.filter((p) => Object.entries(tests).every(([k, t]) => k === except || t(p)))
  const count = (except, fn) => passing(except).filter(fn).length
  let shown = passing()
  if (sort === 'old') shown = [...shown].reverse()
  if (sort === 'name') shown = [...shown].sort((x, y) => x.name.localeCompare(y.name))
  if (sort === 'shots') shown = [...shown].sort((x, y) => (y.shots || 0) - (x.shots || 0))
  const groups = sort === 'new' || sort === 'old' ? groupBy(shown, (p) => dayGroup(p.updatedAt, now)) : [[sort === 'name' ? 'A to Z' : 'Most shots first', shown]]
  const [limit, more] = useMore(shown.length, 24, `${q}|${stage}|${period}|${shape}|${sort}|${view}`)
  const shapes = [...new Set(all.map((p) => p.aspect).filter(Boolean))]

  // the table: header sorts, progress for the visible rows, the rollup and the bulk actions
  const visible = shown.slice(0, limit)
  const visKey = visible.map((p) => p.id).join(',')
  useEffect(() => {
    if (view !== 'table' || !visKey) return
    let off = false
    P().slateProgress(visKey.split(','))
      .then((r) => !off && setProgress((cur) => ({ ...cur, ...r })))
      .catch(() => {})
    return () => {
      off = true
    }
  }, [view, visKey])
  const pctOf = (p) => {
    const c = progress[p.id]
    return c?.shots ? c.finished / c.shots : null
  }
  const tableRows = [...visible].sort((a, b) => {
    const { key, dir } = colSort
    const val = (p) => (key === 'name' ? p.name.toLowerCase() : key === 'shots' ? p.shots || 0 : key === 'acts' ? p.acts || 0 : key === 'progress' ? (pctOf(p) ?? -1) : String(p.updatedAt || ''))
    const x = val(a)
    const y = val(b)
    return (x < y ? -1 : x > y ? 1 : 0) * dir
  })
  const sortBy = (key) => setColSort((cur) => ({ key, dir: cur.key === key ? -cur.dir : key === 'name' ? 1 : -1 }))
  const toggleSel = (id) =>
    setSel((cur) => {
      const next = new Set(cur)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const toggleAll = () => setSel((cur) => (cur.size === tableRows.length ? new Set() : new Set(tableRows.map((p) => p.id))))
  const rollup = shown.reduce(
    (t, p) => {
      t.shots += p.shots || 0
      t.seconds += p.seconds || 0
      t.prompted += p.prompted || 0
      t.planned += p.planned || 0
      if (p.firstDay && (!t.firstDay || p.firstDay < t.firstDay)) t.firstDay = p.firstDay
      if (p.lastDay && (!t.lastDay || p.lastDay > t.lastDay)) t.lastDay = p.lastDay
      return t
    },
    { shots: 0, seconds: 0, prompted: 0, planned: 0, firstDay: null, lastDay: null }
  )
  async function exportSelected() {
    try {
      const r = await P().exportShotLists([...sel])
      notify(`${r.written} shot list${r.written === 1 ? '' : 's'} written to ${r.dir}.`, 'info')
      window.ivstudio.files.reveal({ path: r.dir }).catch(() => {})
    } catch (err) {
      notify(err.message)
    }
  }

  return (
    <div className="projects shelf-page">
      <Stage effect="spotlight" art="projects" title="Projects" kicker="Every film, one slate">
        <QuickBar search label="Search films" placeholder="Search your films" value={q} onChange={setQ} results=".shelf-tools" found={shown.length} noun="film" alt={{ label: '+ New film', onClick: create, disabled: busy }} />
      </Stage>
      <p className="lede">
        Turn an idea into a film — a short, or a feature in acts.
        <span className="lede-small dim">Say what it's about, get a script, cast your characters, see it as a storyboard, then film it shot by shot and watch it come together. The table runs a whole slate at once.</span>
        {agent && (
          <button className="btn btn-small proj-ask" onClick={() => askAgent({ text: 'Let’s make a short film together, one step at a time. It’s about ' })} title={`${agent} walks it through script, cast, storyboard, shots and rough cut, and stops for your OK at each step`}>
            Make one with {agent}
          </button>
        )}
      </p>
      <div className="shelf-tools">
        <div className="shelf-bar">
          <div className="segmented" role="tablist" aria-label="Where it is">
            {[['all', 'All', count('stage', () => true)], ...STAGES.map(([id, name]) => [id, name, count('stage', (p) => stageOf(p) === id)])].map(([id, name, n]) => (
              <button key={id} role="tab" aria-selected={stage === id} className={stage === id ? 'on' : ''} onClick={() => setStage(id)}>
                {name} <span className="dim">{n}</span>
              </button>
            ))}
          </div>
          {view === 'cards' && (
            <label className="shelf-sort mono">
              Sort
              <select value={sort} onChange={(e) => setSort(e.target.value)}>
                {SORT_FILMS.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="segmented slate-view" role="tablist" aria-label="View">
            <button role="tab" aria-selected={view === 'cards'} className={view === 'cards' ? 'on' : ''} onClick={() => pickView('cards')}>
              Cards
            </button>
            <button role="tab" aria-selected={view === 'table'} className={view === 'table' ? 'on' : ''} onClick={() => pickView('table')} title="Every film as a row: progress, schedule, selection and bulk actions">
              Table
            </button>
          </div>
        </div>
        {all.length > 0 && (
          <FilterPanel id="projects" total={all.length} shown={shown.length} onClear={() => (setPeriod('any'), setShape('all'))} active={[period !== 'any' && WHEN.find(([w]) => w === period)[1], shape !== 'all' && shape].filter(Boolean)}>
            <Chips label="When" value={period} onChange={setPeriod} options={WHEN.map(([id, name]) => [id, name, id === 'any' ? undefined : count('period', (p) => inWhen(id, p.updatedAt, now))])} />
            {shapes.length > 1 && <Chips label="Shape" value={shape} onChange={setShape} options={[['all', 'Any'], ...shapes.map((x) => [x, x, count('shape', (p) => p.aspect === x)])]} />}
          </FilterPanel>
        )}
      </div>
      {items === null && <Loading label="Loading your films" />}
      {items?.length === 0 && (
        <div className="shelf-blank">
          <p>No films yet. Start from an idea, or a script you already have.</p>
          <button className="btn btn-primary" disabled={busy} onClick={create}>
            Start a film
          </button>
        </div>
      )}
      {items?.length > 0 && shown.length === 0 && <p className="dim">No films match.</p>}

      {view === 'table' && shown.length > 0 && (
        <>
          <p className="mono small dim slate-rollup">
            {plural(shown.length, 'film')} · {plural(rollup.shots, 'shot')} · {clock(rollup.seconds)} planned · {rollup.prompted} prompted · {rollup.planned} scheduled
            {rollup.firstDay ? ` · ${rollup.firstDay} → ${rollup.lastDay}` : ''}
          </p>
          {sel.size > 0 && (
            <div className="slate-bulk">
              <span className="mono small">{sel.size} selected</span>
              <button className="btn btn-small" onClick={exportSelected} title="Every selected film's shot list (Markdown, with prompts) into one folder">
                Export shot lists
              </button>
              <button className="link-btn mono small" onClick={() => setSel(new Set())}>
                Clear
              </button>
            </div>
          )}
          <table className="mdash-table slate-table">
            <thead>
              <tr className="mono small dim">
                <th>
                  <input type="checkbox" checked={tableRows.length > 0 && sel.size === tableRows.length} onChange={toggleAll} aria-label="Select every film shown" />
                </th>
                <th className="slate-sort" onClick={() => sortBy('name')}>
                  Film {colSort.key === 'name' && (colSort.dir > 0 ? '▲' : '▼')}
                </th>
                <th className="slate-sort" onClick={() => sortBy('acts')}>
                  Acts {colSort.key === 'acts' && (colSort.dir > 0 ? '▲' : '▼')}
                </th>
                <th className="slate-sort" onClick={() => sortBy('shots')}>
                  Shots {colSort.key === 'shots' && (colSort.dir > 0 ? '▲' : '▼')}
                </th>
                <th className="slate-sort" onClick={() => sortBy('progress')} title="Finished shots, then takes to pick, filming, failed">
                  Progress {colSort.key === 'progress' && (colSort.dir > 0 ? '▲' : '▼')}
                </th>
                <th>Step</th>
                <th>Scheduled</th>
                <th className="slate-sort" onClick={() => sortBy('updated')}>
                  Updated {colSort.key === 'updated' && (colSort.dir > 0 ? '▲' : '▼')}
                </th>
              </tr>
            </thead>
            <tbody>
              {tableRows.map((p) => {
                const c = progress[p.id]
                const pct = pctOf(p)
                return (
                  <tr key={p.id} className={`slate-row ${sel.has(p.id) ? 'on' : ''}`} onClick={() => openProject(p.id)}>
                    <td onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" checked={sel.has(p.id)} onChange={() => toggleSel(p.id)} aria-label={`Select ${p.name}`} />
                    </td>
                    <td>
                      <span className="slate-name">
                        {p.cover && <img src={fileUrl(p.cover)} alt="" loading="lazy" />}
                        <span>
                          {p.name}
                          {p.logline && <span className="dim small slate-logline"> {p.logline}</span>}
                        </span>
                      </span>
                    </td>
                    <td>{p.acts || 1}</td>
                    <td>{p.scenes}</td>
                    <td>{p.shots}</td>
                    <td>
                      {c ? (
                        <span className="slate-prog" title={`${c.finished} finished · ${c.pick} to pick · ${c.filming} filming · ${c.error} failed · ${c.ready + c.draft} to film`}>
                          <span className="slate-prog-bar">
                            <span style={{ width: `${c.shots ? (c.finished / c.shots) * 100 : 0}%`, background: STATUS_COLOR.finished }} />
                            <span style={{ width: `${c.shots ? (c.pick / c.shots) * 100 : 0}%`, background: STATUS_COLOR.pick }} />
                            <span style={{ width: `${c.shots ? (c.filming / c.shots) * 100 : 0}%`, background: STATUS_COLOR.rendering }} />
                            <span style={{ width: `${c.shots ? (c.error / c.shots) * 100 : 0}%`, background: STATUS_COLOR.error }} />
                          </span>
                          <span className="mono small dim">{Math.round((pct || 0) * 100)}%</span>
                        </span>
                      ) : (
                        <span className="mono small dim">…</span>
                      )}
                    </td>
                    <td>
                      <span className="proj-step-pill">{label[p.step] || 'Idea'}</span>
                    </td>
                    <td className="dim small">{p.firstDay ? `${p.firstDay.slice(5)} → ${p.lastDay.slice(5)}` : '—'}</td>
                    <td className="dim small">{dayGroup(p.updatedAt, now)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </>
      )}

      {view === 'cards' && (
        <Groups
          groups={groups}
          limit={limit}
          render={(p) => (
            <div key={p.id} className="proj-card" role="button" tabIndex={0} onClick={() => openProject(p.id)} onKeyDown={(e) => e.key === 'Enter' && openProject(p.id)}>
              <div className="proj-card-cover">{p.cover ? <img src={fileUrl(p.cover)} alt="" loading="lazy" /> : <span className="mono small dim">{p.aspect}</span>}</div>
              <span className="proj-card-name">{p.name}</span>
              {p.logline && <span className="small dim proj-card-logline">{p.logline}</span>}
              <span className="proj-card-foot mono small">
                <span className="proj-step-pill">
                  {STEPS.findIndex(([id]) => id === p.step) + 1} · {label[p.step] || 'Idea'}
                </span>
                <span className="dim">{p.shots ? plural(p.shots, 'shot') : p.scenes ? plural(p.scenes, 'scene') : 'just started'}</span>
                <button
                  className="link-btn mono small proj-card-map"
                  title="The whole film as a mindmap"
                  onClick={(e) => {
                    e.stopPropagation()
                    openStoryMap('production', p.id)
                  }}
                >
                  map
                </button>
              </span>
            </div>
          )}
        />
      )}
      {more}
    </div>
  )
}

// ---------- one film ----------
export function ProjectPage({ productionId, notify, go, openShot, openEdit, characters, filmShotToCreate, filmShotToPreviz, openStoryMap, openMuseWorkflow, openMuseBrowser, openMuseLocal }) {
  const [v, setV] = useState(null)
  const top = useRef(null)
  const timer = useRef(null)
  // the project page's lens: the wizard, the Dashboard (progress, links into the board) or the Plan (Gantt).
  // Declared with the other hooks: they must run before the !v early return below.
  const [pview, setPview] = useState('wizard')
  // a dashboard/plan link into the board: which scene (and shot) to open once the board shows
  const [boardFocus, setBoardFocus] = useState(null)
  const load = () => P().get(productionId).then(setV, (err) => notify(err.message))
  useEffect(() => {
    load()
    const off = P().onChanged((u) => u.id === productionId && load())
    return () => (off(), clearTimeout(timer.current))
  }, [productionId])
  // while anything is being written, planned, sketched or filmed, look again every few seconds
  useEffect(() => {
    clearTimeout(timer.current)
    if (v && (v.writing || v.filming || v.breakdown?.state === 'running' || v.totals.rendering > 0 || v.totals.sketching > 0)) timer.current = setTimeout(load, 4000)
  }, [v])
  if (!v) return null
  const act = async (fn, ok) => {
    try {
      const r = await fn()
      const said = typeof ok === 'function' ? ok(r) : ok
      if (said) notify(said, 'info')
      await load()
      return r
    } catch (err) {
      notify(err.message)
    }
  }
  const setStep = (step) => {
    setV((cur) => ({ ...cur, step })) // from the newest film: a save just before (Story's Next) has reloaded it
    P().update(v.id, { step }).catch(() => {})
    top.current?.scrollIntoView({ block: 'start' })
  }
  const focusBoard = (sceneId, shotId = null, st = null) => {
    setPview('wizard')
    setStep(st === 'pick' || st === 'finished' || st === 'finishing' ? 'film' : 'board')
    setBoardFocus({ sceneId, shotId, at: Date.now() })
  }
  const at = STEPS.findIndex(([id]) => id === v.step)
  const ctx = { v, setV, act, load, notify, go, openShot, openEdit, characters, setStep, filmShotToCreate, filmShotToPreviz, openMuseWorkflow, openMuseBrowser, openMuseLocal, boardFocus, clearBoardFocus: () => setBoardFocus(null) }
  const t = v.totals
  const filmed = t.finished + t.pick
  const status = {
    idea: v.logline ? v.aspect : '',
    story: v.scenes.length ? plural(v.scenes.length, 'scene') : '',
    cast: v.cast.length ? `${v.cast.length} cast` : '',
    board: t.shots ? plural(t.shots, 'panel') : '',
    film: t.shots && filmed ? `${filmed} of ${t.shots}` : '',
    watch: v.editId ? 'cut' : ''
  }
  return (
    <div className="project" ref={top}>
      <Hero art="projects" help="project" back={{ label: 'All films', onClick: () => go('projects') }} kicker={`Short film · ${v.aspect} · ${t.shots ? `${clock(t.seconds)} planned · ` : ''}${clock(v.targetSeconds)} goal`}>
        <input className="shot-name hero-title-input" value={v.name} aria-label="Film title" onChange={(e) => setV({ ...v, name: e.target.value })} onBlur={(e) => act(() => P().update(v.id, { name: e.target.value.trim() || 'Untitled film' }))} />
      </Hero>
      <div className="proj-map-row">
        <button className={`btn btn-small ${pview === 'dash' ? 'btn-primary' : ''}`} onClick={() => setPview(pview === 'dash' ? 'wizard' : 'dash')} title="Where the whole film stands: every number, every scene and shot, linked to the board">
          Dashboard
        </button>
        <button className={`btn btn-small ${pview === 'plan' ? 'btn-primary' : ''}`} onClick={() => setPview(pview === 'plan' ? 'wizard' : 'plan')} title="Schedule the film: dates on scenes and shots, a Gantt of the whole movie">
          Plan
        </button>
        <button className={`btn btn-small ${pview === 'breakdown' ? 'btn-primary' : ''}`} onClick={() => setPview(pview === 'breakdown' ? 'wizard' : 'breakdown')} title="Pre-production: every scene's elements (setup, cast, props, wardrobe, VFX), the stripboard, and the schedule by setup">
          Breakdown
        </button>
        <button className="btn btn-small" onClick={() => openStoryMap('production', v.id)} title="The whole film as a mindmap: scenes and shots, coloured by what is written, filmed and finished">
          Storyboard map
        </button>
        <button className="btn btn-small" onClick={() => window.ivstudio.story.open(v.id)} title="The scenes and shots in a window of their own, for rewriting the words: every change lands on this board at once">
          Refine story ↗
        </button>
      </div>
      {pview === 'dash' && (
        <>
          <FilmActs v={v} act={act} notify={notify} goScene={(sceneId) => focusBoard(sceneId)} />
          <FilmDash v={v} goScene={(sceneId) => focusBoard(sceneId)} goShot={(sceneId, shotId, st) => focusBoard(sceneId, shotId, st)} />
        </>
      )}
      {pview === 'plan' && <FilmPlan v={v} act={act} goShot={(sceneId, shotId, st) => focusBoard(sceneId, shotId, st)} />}
      {pview === 'breakdown' && <FilmBreakdown v={v} act={act} notify={notify} goPlan={() => setPview('plan')} />}
      {pview === 'wizard' && (
        <>
          <nav className="wiz-steps" aria-label="Steps">
        {STEPS.map(([id, label], i) => (
          <button key={id} className={`wiz-step-btn ${i === at ? 'on' : i < at ? 'done' : ''}`} aria-current={i === at ? 'step' : undefined} onClick={() => setStep(id)}>
            <span className="wiz-step-n">{i < at ? '✓' : i + 1}</span>
            <span className="wiz-step-text">
              <span className="wiz-step-label">{label}</span>
              <span className="wiz-step-status mono">{status[id] || ' '}</span>
            </span>
          </button>
        ))}
      </nav>
      {v.step === 'idea' && <Idea {...ctx} />}
      {v.step === 'story' && <Story {...ctx} />}
      {v.step === 'cast' && <Cast {...ctx} />}
      {v.step === 'board' && <Board {...ctx} mode="board" />}
      {v.step === 'film' && <Board {...ctx} mode="film" />}
      {v.step === 'watch' && <Watch {...ctx} />}
        </>
      )}
    </div>
  )
}

function Foot({ back, next, label, disabled, hint, busy }) {
  return (
    <div className="wiz-foot">
      {back ? (
        <button className="btn" onClick={back}>
          ‹ Back
        </button>
      ) : (
        <span />
      )}
      <span className="small dim wiz-foot-hint">{hint}</span>
      {next && (
        <button className="btn btn-primary wiz-next" disabled={disabled || busy} onClick={next}>
          {busy ? 'Saving…' : label} ›
        </button>
      )}
    </div>
  )
}

// ---------- 1 · Idea ----------
function Idea({ v, act, setStep }) {
  const [logline, setLogline] = useState(v.logline || '')
  const [mins, setMins] = useState(String(v.targetSeconds / 60))
  useEffect(() => setMins(String(v.targetSeconds / 60)), [v.targetSeconds])
  const save = (patch) => act(() => P().update(v.id, patch))
  // the minutes field commits on blur or Enter, clamped to 30 seconds–3 hours
  const commitMins = () => {
    const m = Number(mins)
    if (!Number.isFinite(m) || m <= 0) return setMins(String(v.targetSeconds / 60))
    const s = Math.round(Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, m)) * 60)
    setMins(String(s / 60))
    if (s !== v.targetSeconds) save({ targetSeconds: s })
  }
  const next = async () => {
    if (logline !== v.logline) await save({ logline })
    setStep('story')
  }
  return (
    <section className="wiz-page">
      <h2 className="wiz-q">What's your film about?</h2>
      <p className="wiz-help">A sentence or two is plenty. You can change everything later.</p>
      <textarea className="wiz-big" rows={3} value={logline} placeholder="For example: a potter who can never stop at one more bowl." onChange={(e) => setLogline(e.target.value)} onBlur={() => logline !== v.logline && save({ logline })} />
      <h3 className="wiz-q2">Where will people watch it?</h3>
      <div className="wiz-choices">
        {FORMATS.map(([a, label, sub]) => (
          <button key={a} className={`wiz-choice ${v.aspect === a ? 'on' : ''}`} onClick={() => save({ aspect: a })}>
            <span className="wiz-frame-box">
              <span className={`wiz-frame ${a === '16:9' ? '' : 'tall'}`} style={{ aspectRatio: ratio(a) }} />
            </span>
            <span className="wiz-choice-name">{label}</span>
            <span className="small dim">{sub}</span>
          </button>
        ))}
      </div>
      <h3 className="wiz-q2">How long?</h3>
      <div className="wiz-pills">
        {LENGTHS.map(([s, l]) => (
          <button key={s} className={v.targetSeconds === s ? 'on' : ''} onClick={() => save({ targetSeconds: s })}>
            {l}
          </button>
        ))}
        <label className={LENGTHS.every(([s]) => s !== v.targetSeconds) ? 'on' : ''}>
          <input type="number" min={MIN_MINUTES} max={MAX_MINUTES} step={0.5} value={mins} onChange={(e) => setMins(e.target.value)} onBlur={commitMins} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
          <span>minutes</span>
        </label>
      </div>
      <p className="wiz-help">Every shot is up to 10 seconds, so a minute is about 8 to 12 shots. Type any length up to 3 hours (180 minutes). Short films come out best.</p>
      <Foot next={next} label="Next: the story" disabled={!logline.trim()} hint={logline.trim() ? '' : 'Say what it’s about to go on.'} />
    </section>
  )
}

// ---------- 2 · Story ----------
function Story({ v, act, notify, setStep }) {
  const [text, setText] = useState(v.script?.text || '')
  const [editing, setEditing] = useState(!!v.script?.text)
  const [saving, setSaving] = useState(false)
  const file = useRef(null)
  useEffect(() => {
    // a script written by the writer (or an agent) replaces what's shown
    if (v.writing) return
    setText(v.script?.text || '')
    if (v.script?.text) setEditing(true)
  }, [v.script?.text, v.writing])
  const dirty = text !== (v.script?.text || '')
  const write = async () => {
    if (!v.logline?.trim()) return notify('Say what the film is about on the Idea step first.')
    if (text.trim() && !(await ask({ title: 'Write a new script?', message: 'The writer starts again from your idea and replaces the script here.', confirm: 'Write a new one' }))) return
    act(() => P().writeScript(v.id), 'Your script is ready. Read it through and change anything you like.')
    setEditing(true)
  }
  const pickFile = (e) => {
    const f = e.target.files?.[0]
    if (!f) return
    const r = new FileReader()
    r.onload = () => (setText(String(r.result)), setEditing(true))
    r.readAsText(f)
    e.target.value = ''
  }
  const save = async () => {
    if (!dirty) return v
    setSaving(true)
    const p = await act(() => P().setScript(v.id, text))
    setSaving(false)
    return p
  }
  const next = async () => {
    if (await save()) setStep('cast')
  }
  const lines = v.scenes.reduce((n, s) => n + (s.elements || []).filter((e) => e.type === 'dialogue').length, 0)
  const input = <input ref={file} type="file" accept=".txt,.fountain,.text,.md" hidden onChange={pickFile} />
  if (v.writing)
    return (
      <section className="wiz-page">
        <div className="wiz-working">
          <span className="wiz-spinner" aria-hidden="true" />
          <h2 className="wiz-q">Writing your script…</h2>
          <p className="wiz-help">The writer on this PC turns your idea into scenes and lines. It takes a minute or two.</p>
        </div>
      </section>
    )
  if (!editing)
    return (
      <section className="wiz-page">
        <h2 className="wiz-q">How do you want to start the story?</h2>
        <p className="wiz-help">Whichever you pick, you can read and change every word.</p>
        <div className="wiz-choices three">
          <button className="wiz-choice big" onClick={write}>
            <span className="wiz-choice-icon" aria-hidden="true">
              ✦
            </span>
            <span className="wiz-choice-name">Write it for me</span>
            <span className="small dim">A first draft from your idea, about {LENGTHS.find(([s]) => s === v.targetSeconds)?.[1] || lengthWords(v.targetSeconds)} long.</span>
          </button>
          <button className="wiz-choice big" onClick={() => setEditing(true)}>
            <span className="wiz-choice-icon" aria-hidden="true">
              ✎
            </span>
            <span className="wiz-choice-name">I'll write it</span>
            <span className="small dim">Plain words are fine. No screenplay rules needed.</span>
          </button>
          <button className="wiz-choice big" onClick={() => file.current.click()}>
            <span className="wiz-choice-icon" aria-hidden="true">
              ⇪
            </span>
            <span className="wiz-choice-name">I have a script</span>
            <span className="small dim">Bring in a .txt or .fountain file.</span>
          </button>
        </div>
        {input}
        <p className="small dim" style={{ marginTop: 16 }}>
          Having an AI agent write your script?{' '}
          <button className="link-btn mono small" onClick={downloadScriptInstructions}>
            Download instructions.md
          </button>{' '}
          — the format rules to give it, so the import and shot planning work first try.
        </p>
        <Foot back={() => setStep('idea')} />
      </section>
    )
  return (
    <section className="wiz-page">
      <div className="wiz-head">
        <h2 className="wiz-q">Your story</h2>
        <span className="wiz-tools">
          <button className="link-btn mono small" onClick={write}>
            ✦ Write it for me
          </button>
          <button className="link-btn mono small" onClick={() => file.current.click()}>
            Bring in a file
          </button>
          {!text.trim() && (
            <button className="link-btn mono small" onClick={() => setText(EXAMPLE)}>
              Show me an example
            </button>
          )}
          <button className="link-btn mono small" onClick={downloadScriptInstructions}>
            Instructions.md
          </button>
        </span>
      </div>
      {input}
      <div className="wiz-script">
        <textarea className="wiz-paper" rows={20} value={text} spellCheck placeholder={'In the kitchen, at night. Tess stares at the toaster.\n\nTESS\nToast is done.'} onChange={(e) => setText(e.target.value)} onBlur={save} />
        <aside className="wiz-tip">
          <p className="mono label">How to write it</p>
          <p className="small">Write what we see and hear, in order.</p>
          <p className="small">
            When someone talks, put their name in capitals on its own line, and what they say on the line under it:
          </p>
          <pre className="wiz-tip-eg">{'TESS\nToast is done.'}</pre>
          <p className="small">
            A new place starts with a line like <code>INT. KITCHEN - NIGHT</code> (inside) or <code>EXT. BEACH - DAY</code> (outside).
          </p>
        </aside>
      </div>
      <Foot back={() => setStep('idea')} next={next} label="Next: cast and places" disabled={!text.trim()} busy={saving} hint={v.scenes.length ? `${plural(v.scenes.length, 'scene')} · ${plural(lines, 'spoken line')}` : ''} />
    </section>
  )
}

// ---------- 3 · Cast and places ----------
function Cast({ v, act, characters, notify, go, setStep }) {
  const face = useFaces()
  const [picking, setPicking] = useState(false)
  const [look, setLook] = useState(v.look?.notes || '')
  const [cinema, setCinema] = useState(false)
  const slate = useSlate()
  const save = (patch, ok) => act(() => P().update(v.id, patch), ok)
  const saveLook = (patch) => save({ look: { ...v.look, ...patch } })
  // everyone who speaks in the script, plus anyone cast who doesn't
  const speakers = [...new Set(v.scenes.flatMap((s) => (s.elements || []).filter((e) => e.type === 'dialogue').map((e) => e.who)))]
  const roles = [...speakers, ...v.cast.filter((c) => !speakers.some((s) => first(s) === first(c.as))).map((c) => c.as)]
  const playedBy = (role) => v.cast.find((c) => first(c.as) === first(role))
  const madeUp = (role) => v.cast.find((c) => !c.characterId && first(c.as) === first(role))
  // a speaker no character plays gets a face drawn for this film (kept with its description); anyone else is taken out
  const castRole = (role, characterId) => {
    const old = madeUp(role)
    // their outfit stays with the role whoever plays it
    const wears = playedBy(role)?.outfit ? { outfit: playedBy(role).outfit } : {}
    const drawn = { as: role, characterId: null, description: old?.description || '', face: old?.face || null, ...wears }
    save({ cast: [...v.cast.filter((c) => first(c.as) !== first(role)), ...(characterId ? [{ characterId, as: role, ...wears }] : speakers.includes(role) ? [drawn] : [])] })
  }
  // what someone wears in this film: in every sketch and shot of them (the clothes changed from shot to shot, GitHub #37)
  const setOutfit = (role, outfit) => {
    const c = playedBy(role)
    const entry = c ? { ...c, outfit } : { as: role, characterId: null, description: '', face: null, outfit }
    save({ cast: [...v.cast.filter((x) => first(x.as) !== first(role)), entry] }, outfit ? `${role}'s outfit is saved. Their sketches are marked to redraw.` : undefined)
  }
  const outfitStale = v.scenes.flatMap((s) => s.shots).filter((sh) => sh.outfitStale).length
  const setMade = (role, patch) => save({ cast: [...v.cast.filter((c) => first(c.as) !== first(role)), { as: role, characterId: null, description: '', face: null, ...madeUp(role), ...patch }] })
  const [drawing, setDrawing] = useState('')
  const draw = (key, fn, ok) => async () => (setDrawing(key), await act(fn, ok), setDrawing(''))
  const extras = characters.filter((c) => !v.cast.some((x) => x.characterId === c.id))
  const pictureFor = async (i) => {
    const files = await window.ivstudio.files.pick('picture')
    const list = (Array.isArray(files) ? files : files ? [files] : []).map((f) => f.path || f)
    if (list.length) save({ locations: v.locations.map((x, j) => (j === i ? { ...x, pictures: [list[0], ...x.pictures.filter((p) => p !== list[0])] } : x)) })
  }
  const setPlace = (i, patch) => save({ locations: v.locations.map((x, j) => (j === i ? { ...x, ...patch } : x)) })
  // the person's own picture as a made-up role's face, instead of a drawn one
  const facePicture = async (role) => {
    const files = await window.ivstudio.files.pick('picture')
    const file = (Array.isArray(files) ? files : files ? [files] : []).map((f) => f.path || f)[0]
    if (file) act(() => P().useFace(v.id, role, file), `${role} has your picture as their face. Their sketches are marked to redraw.`)
  }
  // someone who appears but never speaks (an animal, a passer-by): a made-up role so they can have a face too
  const [extra, setExtra] = useState('')
  const addExtra = () => {
    const name = extra.trim()
    if (!name || roles.some((r) => first(r) === first(name))) return setExtra('')
    save({ cast: [...v.cast, { as: name, characterId: null, description: '', face: null }] }, `${name} is in the cast.`)
    setExtra('')
  }
  const preset = LOOKS.find(([, t]) => t === look)
  return (
    <section className="wiz-page">
      <h2 className="wiz-q">Who's in it?</h2>
      <p className="wiz-help">
        A character keeps the same face and voice in every shot. Make new ones on the{' '}
        <button className="link-btn" onClick={() => go('characters')}>
          Characters page
        </button>
        .
      </p>
      {!roles.length && <p className="dim small">No one speaks in the script yet. Add anyone who appears below.</p>}
      {roles.length > 0 && (
        <div className="wiz-outfits">
          <span className="small dim">An outfit keeps the same clothes in every sketch and shot. The storyboard writes any that are empty.</span>
          <button className="btn btn-small" disabled={!!drawing} onClick={draw('outfits', () => P().writeOutfits(v.id, { redo: false }), 'Outfits written from the script.')}>
            {drawing === 'outfits' ? 'Writing…' : 'Write outfits from the script'}
          </button>
          {outfitStale > 0 && (
            <span className="wiz-outfits-stale small">
              {outfitStale === 1 ? 'One shot was' : `${outfitStale} shots were`} written before an outfit changed.{' '}
              <button className="link-btn mono small" disabled={!!drawing} onClick={draw('rewrite', () => P().rewriteOutfitShots(v.id), 'Their prompts are written with the new outfits.')}>
                {drawing === 'rewrite' ? 'Writing…' : 'Write their prompts again'}
              </button>
            </span>
          )}
        </div>
      )}
      <div className="wiz-cast">
        {roles.map((role) => {
          const c = playedBy(role)
          const ch = characters.find((x) => x.id === c?.characterId)
          const made = ch ? null : madeUp(role)
          const pic = face(ch) || made?.face
          return (
            <div key={role} className={`wiz-role ${ch || made?.face ? 'on' : ''}`}>
              <div className="wiz-role-face">{pic ? <img src={fileUrl(pic)} alt="" /> : <span>{role.slice(0, 1)}</span>}</div>
              <span className="wiz-role-name">{role}</span>
              <select value={c?.characterId || ''} onChange={(e) => castRole(role, e.target.value)} aria-label={`Who plays ${role}`}>
                <option value="">{speakers.includes(role) || made ? 'Made up for this film' : 'Not in it'}</option>
                {characters.map((x) => (
                  <option key={x.id} value={x.id}>
                    Played by {x.name}
                  </option>
                ))}
              </select>
              {ch && !ch.voiceId && <span className="mono small dim">No voice yet: H3 gives them one.</span>}
              {!ch && (speakers.includes(role) || made) && (
                <>
                  <textarea rows={2} key={`d${made?.description || ''}`} defaultValue={made?.description || ''} placeholder="What do they look like? Age, face, hair." aria-label={`What ${role} looks like`} onBlur={(e) => e.target.value !== (made?.description || '') && setMade(role, { description: e.target.value })} />
                  <span className="wiz-role-acts">
                    <button className="link-btn mono small" disabled={!!drawing} onClick={draw(role, () => P().drawFace(v.id, role, { again: !!made?.face }), `${role}'s face is drawn. Their sketches are marked to redraw.`)}>
                      {drawing === role ? 'Drawing…' : made?.face ? 'Draw a new face' : 'Draw their face now'}
                    </button>
                    <button className="link-btn mono small" disabled={!!drawing} onClick={() => facePicture(role)}>
                      Use a picture
                    </button>
                  </span>
                  {!made?.face && drawing !== role && <span className="mono small dim">Or it's drawn when the storyboard is sketched. A picture of just their face works best.</span>}
                </>
              )}
              {(ch || speakers.includes(role) || made) && (
                <label className="wiz-role-outfit">
                  <span className="mono small dim">Wears</span>
                  <textarea rows={2} key={`o${c?.outfit || ''}`} defaultValue={c?.outfit || ''} placeholder="e.g. a green shirt, grey jeans" aria-label={`What ${role} wears`} onBlur={(e) => e.target.value.trim() !== (c?.outfit || '') && setOutfit(role, e.target.value.trim())} />
                </label>
              )}
            </div>
          )
        })}
      </div>
      <div className="wiz-extras">
        <span className="small dim">Someone who doesn't speak:</span>
        <input className="wiz-extra-name" value={extra} placeholder="A name, e.g. Bramble the dog" aria-label="Someone who doesn't speak" onChange={(e) => setExtra(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addExtra()} />
        <button className="btn btn-small" disabled={!extra.trim()} onClick={addExtra}>
          Add
        </button>
      </div>
      {extras.length > 0 && (
        <div className="wiz-extras">
          <span className="small dim">Add someone else:</span>
          {extras.map((c) => (
            <button key={c.id} className="wiz-extra" onClick={() => save({ cast: [...v.cast, { characterId: c.id, as: c.name.split(' ')[0] }] })}>
              <span className="wiz-extra-face">{face(c) ? <img src={fileUrl(face(c))} alt="" /> : c.name.slice(0, 1)}</span>
              {c.name.split(' ')[0]}
            </button>
          ))}
        </div>
      )}

      <h2 className="wiz-q wiz-q-gap">Where does it happen?</h2>
      <div className="wiz-outfits">
        <span className="small dim">Describe each place, or add a photo of the real set — every shot there uses it. With no photo, one is drawn for you when the storyboard is sketched, or draw them all now.</span>
        <button
          className="btn btn-small"
          disabled={!!drawing}
          title="Draws an AI picture of every place that doesn't have one yet, from its description and the film's look — the same picture the storyboard would draw. A place with a real photo is left alone."
          onClick={draw('places', () => P().drawPlaces(v.id), (r) => (r?.drawn ? `Drew ${plural(r.drawn, 'background')}.` : 'Every place already has a picture.'))}
        >
          {drawing === 'places' ? 'Drawing…' : 'Generate all backgrounds'}
        </button>
      </div>
      <div className="wiz-places">
        {v.locations.map((l, i) => (
          <div key={l.id} className="wiz-place">
            <button className="wiz-place-pic" style={{ aspectRatio: ratio(v.aspect) }} onClick={() => pictureFor(i)} title={l.pictures[0] ? 'Change the photo of the set' : 'Upload a real photo of the set'}>
              {l.pictures[0] ? <img src={fileUrl(l.pictures[0])} alt="" /> : <span className="small dim">+ Add a photo of the set</span>}
            </button>
            <input className="wiz-place-name" defaultValue={l.name} aria-label="Place name" onBlur={(e) => e.target.value !== l.name && setPlace(i, { name: e.target.value })} />
            <textarea rows={3} defaultValue={l.description} placeholder="What does it look like? The room, the light, the colours." onBlur={(e) => e.target.value !== l.description && setPlace(i, { description: e.target.value })} />
            <span className="wiz-place-foot">
              {l.pictures[0] && (
                <button className="link-btn mono small" onClick={() => setPlace(i, { pictures: [] })}>
                  Remove photo
                </button>
              )}
              <button className="link-btn mono small" onClick={() => save({ locations: v.locations.filter((_, j) => j !== i) })}>
                Remove place
              </button>
            </span>
            {l.pictures[0] && (
              <div className="wiz-angles">
                {(l.angles || [])
                  .filter((a) => ANGLE_NAMES[a.view] && (!a.from || a.from === l.pictures[0]))
                  .map((a) => (
                    <figure key={a.view} title={ANGLE_NAMES[a.view]}>
                      <img src={fileUrl(a.file)} alt="" style={{ aspectRatio: ratio(v.aspect) }} />
                      <figcaption className="mono small dim">{ANGLE_NAMES[a.view]}</figcaption>
                    </figure>
                  ))}
                <button className="link-btn mono small" disabled={!!drawing} title="The same place from a quarter turn, from the side and from further back, so shots from other angles keep the room (about a minute each)" onClick={draw(l.id, () => P().drawAngles(v.id, l.id), 'More angles drawn. Turned and wide shots use them.')}>
                  {drawing === l.id ? 'Drawing the angles…' : (l.angles || []).some((a) => ANGLE_NAMES[a.view] && (!a.from || a.from === l.pictures[0])) ? 'Draw the angles again' : '+ More angles'}
                </button>
              </div>
            )}
          </div>
        ))}
        <button className="wiz-place wiz-place-add" onClick={() => save({ locations: [...v.locations, { name: 'New place', description: '', pictures: [] }] })}>
          + Add a place
        </button>
      </div>

      <h2 className="wiz-q wiz-q-gap">What should it look like?</h2>
      <div className="wiz-pills">
        {LOOKS.map(([name, notes]) => (
          <button key={name} className={look === notes ? 'on' : ''} onClick={() => (setLook(notes), save({ look: { ...v.look, notes } }))}>
            {name}
          </button>
        ))}
      </div>
      <textarea className="wiz-look" rows={2} value={look} placeholder="Or say it in your own words: 35 mm film, warm lamp light, muted greens." onChange={(e) => setLook(e.target.value)} onBlur={() => look !== (v.look?.notes || '') && save({ look: { ...v.look, notes: look } })} />
      {!preset && look && <p className="mono small dim">Your own look.</p>}
      <div className="lora-tray">
        {(v.look?.loras || []).map((l, i) => (
          <div key={l.name} className="lora-chip">
            <div className="lora-chip-body">
              <span className="lora-chip-name" title={l.name}>
                {l.title || l.name.split(/[\\/]/).pop()}
              </span>
              <div className="lora-chip-strength">
                <input type="range" min={0} max={1.5} step={0.05} defaultValue={l.strength} onMouseUp={(e) => save({ look: { ...v.look, loras: v.look.loras.map((x, j) => (j === i ? { ...x, strength: Number(e.target.value) } : x)) } })} />
                <span className="mono small">{Number(l.strength).toFixed(2)}</span>
              </div>
            </div>
            <button className="lora-chip-x" aria-label="Remove" onClick={() => save({ look: { ...v.look, loras: v.look.loras.filter((_, j) => j !== i) } })}>
              ×
            </button>
          </div>
        ))}
        <button className="lora-add" onClick={() => setPicking(true)}>
          + Style LoRA
        </button>
      </div>
      {picking && <LoraPicker notify={notify} go={go} onClose={() => setPicking(false)} onPick={(l) => (setPicking(false), save({ look: { ...v.look, loras: [...(v.look?.loras || []), { name: l.name, strength: 0.8, title: l.title }] } }))} />}
      <div className="wiz-craft" data-tour="film-cinema">
        <h3 className="wiz-q-small">Cinematography</h3>
        <p className="small dim">Film stock, lenses, light and camera for the whole film. Each goes into every shot's prompt.</p>
        <CinemaChips value={v.look?.setups || []} onChange={(setups) => saveLook({ setups })} onOpen={() => setCinema(true)} label={v.look?.setups?.length ? 'Add more' : 'Choose the cinematography'} />
      </div>
      {cinema && <CinemaPicker value={v.look?.setups || []} onChange={(setups) => saveLook({ setups })} onClose={() => setCinema(false)} />}
      <div className="wiz-craft" data-tour="film-lookbook">
        <h3 className="wiz-q-small">Lookbook</h3>
        <p className="small dim">Name a film, a director or a cinematographer, or describe the look. It becomes look language for every shot, with no names in it.</p>
        <LookbookBox value={v.look?.lookbook || null} onChange={(lookbook) => saveLook({ lookbook })} writer={slate?.writer} />
      </div>

      <details className="wiz-more">
        <summary className="mono small">Props (optional)</summary>
        <p className="small dim">Things that matter to the story, like a car or a ring. Their description goes into every shot's prompt that names them.</p>
        <div className="wiz-places">
          {v.props.map((x, i) => (
            <div key={x.id} className="wiz-place">
              <input className="wiz-place-name" defaultValue={x.name} onBlur={(e) => e.target.value !== x.name && save({ props: v.props.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)) })} />
              <textarea rows={2} defaultValue={x.description} placeholder="What it looks like." onBlur={(e) => e.target.value !== x.description && save({ props: v.props.map((y, j) => (j === i ? { ...y, description: e.target.value } : y)) })} />
              <button className="link-btn mono small" onClick={() => save({ props: v.props.filter((_, j) => j !== i) })}>
                Remove
              </button>
            </div>
          ))}
          <button className="wiz-place wiz-place-add" onClick={() => save({ props: [...v.props, { name: 'Prop', description: '', pictures: [] }] })}>
            + Add a prop
          </button>
        </div>
      </details>
      <Foot back={() => setStep('story')} next={() => setStep('board')} label="Next: the storyboard" />
    </section>
  )
}

// ---------- the film's own models and speed (GitHub #34) ----------
// Draw with: the picture model for sketches, places and faces (an editing one keeps faces and the place).
// Speed: Create's presets for the previews and the finish; "Each shot's own" keeps 0.4 MP previews and a 2 MP finish.
function FilmSettings({ v, act }) {
  const [fams, setFams] = useState(null)
  // the app-wide first-render size (Settings → Your PC → First renders) beats a preset's preview size
  const [firstMp] = useFirstRenders()
  useEffect(() => {
    let live = true
    window.ivstudio.images.status().then((s) => live && setFams(s?.families || []), () => live && setFams([]))
    return () => {
      live = false
    }
  }, [])
  const s = v.settings || {}
  const save = (patch, ok) => act(() => P().update(v.id, { settings: { ...s, ...patch } }), ok)
  const picked = fams?.find((f) => f.id === s.picture)
  // shots whose prompt was written for the other video model (productions.js writtenForOther)
  const other = v.scenes.flatMap((x) => x.shots).filter((sh) => String(sh.prompt || '').trim() && (sh.promptFor || 'h3') !== (s.video || 'h3')).length
  const [rewriting, setRewriting] = useState(false)
  return (
    <div className="wiz-settings">
      <label className="small" title="The picture model that draws this film's sketches, places and made-up faces. One that edits keeps each person's face and the place in every sketch.">
        <span className="dim">Draw with</span>
        <select value={s.picture || 'auto'} onChange={(e) => save({ picture: e.target.value }, 'Saved. Redraw sketches to see the new model.')} aria-label="Picture model for sketches">
          <option value="auto">Auto (Settings → Sketches)</option>
          {(fams || []).filter((f) => f.ready && f.models?.length).map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}{f.edit ? '' : ' (from words: faces not kept)'}
            </option>
          ))}
          <option value="h3image-runpod">MiniMax H3 Image on RunPod — the uncensored cloud GPU</option>
          {s.picture && s.picture !== 'auto' && s.picture !== 'h3image-runpod' && fams && !picked?.ready && <option value={s.picture}>{picked?.label || s.picture} (not set up)</option>}
        </select>
      </label>
      <label className="small" title="Preview size, steps and the finish for every shot of this film: Create's speed presets">
        <span className="dim">Speed</span>
        <select value={s.speed || ''} onChange={(e) => save({ speed: e.target.value || null }, 'Saved. It applies to the next takes you film.')} aria-label="Speed for this film">
          <option value="">Each shot: {firstMp || 0.4} MP, finish 2 MP</option>
          {Object.entries(SPEEDS).map(([id, x]) => (
            <option key={id} value={id}>
              {x.label}: {firstMp || x.previewMp} MP, {x.steps} steps, finish {x.finalMp} MP{x.upscale2x ? ' + 2×' : ''}
            </option>
          ))}
        </select>
      </label>
      <FirstRenders compact label="First takes" />
      <label className="small" title="The video model that films every shot. MiniMax H3 follows the prompt closely and keeps characters with their LoRAs and faces; LTX 2.5 is quicker and suits cartoons and animation, keeping people the same through each shot's sketch.">
        <span className="dim">Video</span>
        <select value={s.video || 'h3'} onChange={(e) => save({ video: e.target.value }, e.target.value === 'ltx' ? 'LTX 2.5 films this film now. Write the prompts again for it (Cast and places, or each shot).' : 'MiniMax H3 films this film now.')} aria-label="Video model for this film">
          <option value="h3">MiniMax H3</option>
          <option value="ltx">LTX 2.5 (quicker, for animation)</option>
        </select>
      </label>
      {other > 0 && (
        <span className="small wiz-settings-stale">
          {other === 1 ? 'One shot was' : `${other} shots were`} written for {s.video === 'ltx' ? 'MiniMax H3' : 'LTX 2.5'}.{' '}
          <button className="link-btn mono small" disabled={rewriting} onClick={async () => (setRewriting(true), await act(() => P().rewriteOutfitShots(v.id), 'Prompts written for this film’s video model.'), setRewriting(false))}>
            {rewriting ? 'Writing…' : 'Write them again'}
          </button>
        </span>
      )}
    </div>
  )
}

// ---------- 4 · Storyboard and 5 · Film it: one board of panels ----------
function Board({ v, act, characters, openShot, setStep, mode, filmShotToCreate, filmShotToPreviz, openMuseWorkflow, openMuseBrowser, openMuseLocal, boardFocus, clearBoardFocus }) {
  const [open, setOpen] = useState(null) // { sceneId, shotId } in the drawer
  const [takes, setTakes] = useState(null) // shot id whose takes are being picked
  // takes per shot, remembered on this PC
  const [previews, setPreviewCount] = useState(() => {
    try {
      return Number(localStorage.getItem('iv.filmTakes')) === 2 ? 2 : 3
    } catch {
      return 3
    }
  })
  const setPreviews = (n) => {
    setPreviewCount(n)
    try {
      localStorage.setItem('iv.filmTakes', String(n))
    } catch {}
  }
  const [fromSketch, setFromSketch] = useState(true)
  const face = useFaces()
  const fb = useFilmBoard(v)
  // a Dashboard or Plan link landed here: unfold the scene, scroll to it, open the shot's drawer. The focus is
  // cleared after the jump, not before: clearing re-renders, and this effect's cleanup would kill the timer.
  useEffect(() => {
    if (!boardFocus) return
    const { sceneId, shotId } = boardFocus
    if (fb.shut.has(sceneId)) fb.toggleShut(sceneId)
    const t = setTimeout(() => {
      document.getElementById(`film-scene-${sceneId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      if (shotId) setOpen({ sceneId, shotId })
      clearBoardFocus?.()
    }, 60)
    return () => clearTimeout(t)
  }, [boardFocus])
  const b = v.breakdown
  const t = v.totals
  const planning = b?.state === 'running'
  const all = v.scenes.flatMap((s) => s.shots)
  const stale = v.scenes.filter((s) => s.stale || !s.shots.length)
  const unsketched = all.filter((s) => !s.sketch && !s.sketchSet).length
  const plan = () => act(() => P().breakDown(v.id, { sketch: true }), 'Planning the shots. Each panel gets a sketch when its shot is planned.')
  const toFilm = all.filter((s) => s.prompt && !s.projectId)
  const shotAt = open && v.scenes.find((s) => s.id === open.sceneId)?.shots.find((s) => s.id === open.shotId)
  const takesShot = takes && all.find((s) => s.id === takes)
  const film = mode === 'film'
  // the animatic: { making } while it's built, then { file, seconds, ... } in a player
  const [animatic, setAnimatic] = useState(null)
  // the previz: the film watched from cheap drafts, each shot decided — the modal is { open: true }
  const [previz, setPreviz] = useState(null)
  const playAnimatic = async (voice) => {
    setAnimatic({ making: true, voice })
    const r = await act(() => P().animatic(v.id, { voice }))
    setAnimatic(r?.file ? { ...r, open: true } : null)
  }
  const unvoiced = all.filter((s) => s.line && !s.voiceLine && characters.find((c) => c.id === s.character)?.voiceId).length
  const addShot = async (sc) => {
    const p = await act(() => P().editShot(v.id, sc.id, sc.shots.at(-1)?.id || null, { add: true, action: '', seconds: 5 }))
    const added = p?.scenes.find((s) => s.id === sc.id)?.shots.at(-1)
    if (added) setOpen({ sceneId: sc.id, shotId: added.id })
  }
  // the picked shots, worked on together from the bulk bar
  const queueDirector = (scope) => act(
    () => window.ivstudio.muse.queue({ filmId: v.id, scope }),
    (q) => `${q.total} Director ${scope === 'shot' ? 'shot' : 'scene'} workflow${q.total === 1 ? '' : 's'} saved in the offline queue. Start them from Render queue.`
  )
  const filmPicked = async () => {
    const r = await act(() => P().renderShots(v.id, [...fb.selected], { previews, fromSketch }), (jobs) => (jobs?.length ? `Filming ${plural(jobs.length, 'shot')}.` : 'Nothing new to film: those shots are filming already or have no prompt yet.'))
    if (r) fb.clear()
  }
  const sketchPicked = async () => {
    const r = await act(() => P().sketch(v.id, { shotIds: [...fb.selected] }), (jobs) => `Sketching ${plural(jobs.length, 'panel')}.`)
    if (r) fb.clear()
  }
  const deletePicked = async () => {
    const n = fb.selected.size
    if (!(await ask({ title: `Delete ${plural(n, 'shot')}?`, message: 'They leave the board. Anything already filmed stays in Shots and the Library.', confirm: 'Delete them' }))) return
    const r = await act(() => P().removeShots(v.id, [...fb.selected]), `Deleted ${plural(n, 'shot')}.`)
    if (r) fb.clear()
  }

  if (!v.scenes.length)
    return (
      <section className="wiz-page">
        <div className="wiz-working">
          <h2 className="wiz-q">The story comes first</h2>
          <p className="wiz-help">The storyboard is made from your script.</p>
          <button className="btn btn-primary" onClick={() => setStep('story')}>
            Go to the story
          </button>
        </div>
      </section>
    )
  if (!all.length && !planning)
    return (
      <section className="wiz-page">
        <div className="wiz-board-empty">
          <div className="wiz-ghosts" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} style={{ aspectRatio: ratio(v.aspect) }} />
            ))}
          </div>
          <h2 className="wiz-q">Turn the script into a storyboard</h2>
          <p className="wiz-help">Techlit Studio reads your script and plans every shot: what we see, the camera and who speaks. Then it sketches each panel, so you can see the film before you make it. Planning uses your prompt writer (Settings → Prompt writer) and takes a minute or two.</p>
          {b?.state === 'error' && <p className="small pink">The last try stopped: {b.error}</p>}
          <button className="btn btn-primary wiz-next" onClick={plan}>
            ✦ Plan my storyboard
          </button>
        </div>
        <Foot back={() => setStep('cast')} />
      </section>
    )
  return (
    <section className="wiz-page wide">
      {film ? (
        <div className="wiz-banner">
          <div>
            <h2 className="wiz-q">Film it</h2>
            <p className="wiz-help">
              Each shot is filmed {previews} ways{fromSketch && t.sketched ? ', starting from its sketch' : ''}. Pick the take you like best and it's finished in full quality. A character with a voice speaks their lines in it, once voices are set up on Audio → Voices.
            </p>
          </div>
          <div className="wiz-banner-act">
            <span className="mono small dim">
              {v.filming ? `Saying the lines first · ${plural(v.filming.waiting, 'shot')} to go` : `${t.finished} done · ${t.pick} to pick · ${t.rendering} filming`}
            </span>
            {t.sketched > 0 && (
              <label className="wiz-check small" title="Each shot opens exactly on its storyboard sketch, so the film keeps its framing and faces">
                <input type="checkbox" checked={fromSketch} onChange={(e) => setFromSketch(e.target.checked)} /> Start each shot from its sketch
              </label>
            )}
            <div className="segmented" title="Takes per shot">
              {[2, 3].map((n) => (
                <button key={n} className={previews === n ? 'on' : ''} onClick={() => setPreviews(n)}>
                  {n} takes
                </button>
              ))}
            </div>
            <button className="btn btn-small" disabled={!all.length} onClick={() => queueDirector('shot')} title="Build or reuse each shot’s saved Director workflow and prepare the whole film offline.">Queue all Director shots</button>
            <button className="btn btn-small" disabled={!v.scenes.length} onClick={() => queueDirector('scene')} title="Build or reuse each scene’s multi-CUT Director workflow and prepare the whole film offline.">Queue all Director scenes</button>
            <button
              className="btn btn-small"
              disabled={!v.scenes.length}
              title="Render every approved shot setup that has no takes, one at a time, unattended (setups are approved in Create → Approve setup)."
              onClick={async () => {
                try {
                  const list = await window.ivstudio.createSetups.night(v.id)
                  const runnable = list.filter((i) => i.runnable)
                  if (!runnable.length) return notify('Nothing to render overnight — approve some shot setups first (Create → Approve setup).', 'info')
                  const started = await window.ivstudio.createSetups.nightStart(v.id)
                  notify(`Overnight run started — ${started.started} shot${started.started === 1 ? '' : 's'} queued. Progress shows in Story Builder.`, 'info')
                } catch (err) {
                  notify(err.message)
                }
              }}
            >
              Overnight
            </button>
            <button className="btn btn-primary" disabled={!toFilm.length || !!v.filming} onClick={() => act(() => P().renderScene(v.id, null, { previews, fromSketch }), (jobs) => `Filming ${plural(jobs.length, 'shot')}.`)}>
              {v.filming ? 'Getting the shots ready…' : toFilm.length ? `Film ${toFilm.length === all.length ? 'every shot' : `the ${plural(toFilm.length, 'shot')} left`} · about ${estimate(toFilm, previews)} min` : 'Every shot is filmed'}
            </button>
          </div>
        </div>
      ) : (
        <div className="wiz-banner">
          <div>
            <h2 className="wiz-q">Your storyboard</h2>
            <p className="wiz-help">Click a panel to change what happens, the camera or the line. Happy with it? Go on and film it.</p>
          </div>
          <div className="wiz-banner-act">
            {planning ? (
              <span className="mono small busy">
                Planning scene {Math.min(b.scenesDone + 1, b.scenes)} of {b.scenes} · prompts {b.shotsDone} of {b.shots}
              </span>
            ) : (
              <>
                {t.sketching > 0 && <span className="mono small busy">Sketching {plural(t.sketching, 'panel')}…</span>}
                <button className="btn btn-small" disabled={!!animatic?.making || !all.length} title="The sketches played in order with the lines, before anything is filmed" onClick={() => playAnimatic(false)}>
                  {animatic?.making ? 'Making the animatic…' : '▶ Play the animatic'}
                </button>
                <button className="btn btn-small" disabled={!all.length} title="Watch the film from cheap drafts, decide each shot — good, remove, or try again — then finish only what survives" onClick={() => setPreviz({ open: true })}>
                  ▶ Previz
                </button>
                {stale.length > 0 && (
                  <button className="btn btn-small btn-primary" onClick={plan}>
                    Plan the {plural(stale.length, 'changed scene')}
                  </button>
                )}
                {unsketched > 0 && !t.sketching && (
                  <button className="btn btn-small" onClick={() => act(() => P().sketch(v.id), (r) => `Sketching ${plural(r.length, 'panel')}.`)}>
                    Sketch {unsketched === all.length ? 'every panel' : `the ${plural(unsketched, 'panel')} left`}
                  </button>
                )}
                <span className="wiz-shotlist" data-tour="film-shotlist">
                  <button className="link-btn mono small" title="The shot list as a Markdown document, a table per scene" onClick={() => act(() => P().shotList(v.id, 'md'), (f) => (f ? `Shot list saved: ${f}` : null))}>
                    Shot list
                  </button>
                  <button className="link-btn mono small" title="One row per shot, with its prompt, for a spreadsheet" onClick={() => act(() => P().shotList(v.id, 'csv'), (f) => (f ? `Shot list saved: ${f}` : null))}>
                    CSV
                  </button>
                </span>
                <button
                  className="link-btn mono small"
                  title="Hermes writes a visual description for every character without one"
                  onClick={() => act(() => P().writeCastPrompts(v.id), (r) => (r?.written ? `Wrote ${r.written} character prompt(s).` : 'Every character already has a description.'))}
                >
                  Character prompts
                </button>
                <button
                  className="link-btn mono small"
                  title="Hermes writes an establishing-shot prompt for every place without one"
                  onClick={() => act(() => P().writeEnvironmentPrompts(v.id), (r) => (r?.written ? `Wrote ${r.written} place prompt(s).` : 'Every place already has a prompt.'))}
                >
                  Place prompts
                </button>
                <button
                  className="link-btn mono small"
                  title="Puts a written establishing shot at the head of each scene that lacks one"
                  onClick={() => act(() => P().addEstablishingShots(v.id), (r) => (r?.added ? `Added ${r.added} establishing shot(s).` : 'Nothing added — write place prompts first, or every scene already has one.'))}
                >
                  Establishing shots
                </button>
                <button
                  className="link-btn mono small"
                  onClick={async () => (await ask({ title: 'Plan it all again?', message: 'Every scene gets new shots, prompts and sketches. Anything you filmed stays in Shots and the Library.', confirm: 'Plan it again' })) && act(() => P().breakDown(v.id, { redo: true, sketch: true }))}
                >
                  Plan it all again
                </button>
              </>
            )}
          </div>
        </div>
      )}
      <FilmSettings v={v} act={act} />
      <BoardTools fb={fb} scenes={v.scenes} />
      {b?.sketchError && !film && <p className="small pink">Sketches: {b.sketchError}</p>}
      {b?.state === 'done' && !film && b.cutScenes?.length > 0 && (
        <p className="small pink">
          The writer’s answer for scene {b.cutScenes.join(', ')} was cut short, so it may be missing its last moments. Check it, or{' '}
          <button className="link-btn small" onClick={() => act(() => P().breakDown(v.id, { sceneIds: b.cutScenes.map((n) => v.scenes[n - 1]?.id).filter(Boolean), sketch: true }))}>
            plan {b.cutScenes.length === 1 ? 'it' : 'them'} again
          </button>
          .
        </p>
      )}
      {b?.state === 'done' && !film && b.promptErrors > 0 && (
        <p className="small pink">{b.promptErrors === 1 ? 'One shot has' : `${b.promptErrors} shots have`} no prompt yet: the writer’s answer couldn’t be read. Open the shot and press Write the prompt.</p>
      )}
      {b?.state === 'done' && !film && b.restoredLines > 0 && (
        <p className="small dim">
          The writer left out {b.restoredLines === 1 ? 'one line' : `${b.restoredLines} lines`} of your script, so {b.restoredLines === 1 ? 'it has a shot' : 'they have shots'} of {b.restoredLines === 1 ? 'its' : 'their'} own, in a plain medium close-up. Open {b.restoredLines === 1 ? 'it' : 'them'} to change the camera or the action.
        </p>
      )}
      {fb.view === 'lines' ? (
        <LinesTable v={v} scenes={v.scenes.filter((sc) => !fb.filtering || fb.shown(sc).length)} act={act} characters={characters} nums={fb.nums} onOpen={(sc, sh) => (film && sh.state.status === 'pick' ? setTakes(sh.id) : setOpen({ sceneId: sc.id, shotId: sh.id }))} />
      ) : (
        v.scenes.map((sc, k) => {
          const shots = fb.shown(sc)
          if (fb.filtering && !shots.length) return null
          const shut = fb.shut.has(sc.id)
          return (
            <div key={sc.id} className="wiz-scene" id={`film-scene-${sc.id}`}>
              <div className="wiz-scene-head">
                <button className="wiz-scene-fold" aria-expanded={!shut} aria-label={shut ? `Open scene ${k + 1}` : `Fold scene ${k + 1} away`} onClick={() => fb.toggleShut(sc.id)}>
                  {shut ? '▸' : '▾'}
                </button>
                <span className="wiz-scene-n">Scene {k + 1}</span>
                <span className="wiz-scene-place">
                  {sc.location || sc.heading}
                  {sc.time ? ` · ${sc.time.toLowerCase()}` : ''}
                </span>
                <SceneProg sc={sc} />
                {fb.filtering && (
                  <span className="mono small dim">
                    {shots.length} of {sc.shots.length} shown
                  </span>
                )}
                {sc.stale && <span className="mono small pink">script changed</span>}
                {sc.shots.length > 0 && <><button className="link-btn mono small" onClick={() => openMuseBrowser({ filmId: v.id, sceneId: sc.id })}>ComfyUI ↗</button><button className="link-btn mono small" onClick={() => openMuseLocal({ filmId: v.id, sceneId: sc.id })}>Local ComfyUI</button><button className="link-btn mono small" onClick={() => openMuseWorkflow({ filmId: v.id, sceneId: sc.id })}>Edit offline</button></>}
                {film && sc.shots.some((s) => s.prompt && !s.projectId) && (
                  <button className="link-btn mono small" onClick={() => act(() => P().renderScene(v.id, sc.id, { previews, fromSketch }), (jobs) => `Filming ${plural(jobs.length, 'shot')}.`)}>
                    Film this scene
                  </button>
                )}
              </div>
              {!shut && !film && <SceneTools v={v} sc={sc} k={k} act={act} planning={planning} />}
              {!shut && fb.view === 'table' && (
                <ShotTable
                  v={v}
                  sc={sc}
                  shots={shots}
                  act={act}
                  characters={characters}
                  nums={fb.nums}
                  selecting={fb.selecting}
                  selected={fb.selected}
                  onToggle={fb.toggle}
                  onOpen={(sh) => (film && sh.state.status === 'pick' ? setTakes(sh.id) : setOpen({ sceneId: sc.id, shotId: sh.id }))}
                  onAdd={!film && !planning && !fb.filtering ? () => addShot(sc) : null}
                />
              )}
              {!shut && fb.view === 'panels' && (
                <div className="wiz-panels">
                  {shots.map((sh) => (
                    <Panel
                      key={sh.id}
                      v={v}
                      sh={sh}
                      n={fb.nums.get(sh.id)}
                      film={film}
                      ch={characters.find((c) => c.id === sh.character)}
                      face={face}
                      picking={fb.selecting}
                      picked={fb.selected.has(sh.id)}
                      onClick={() => (fb.selecting ? fb.toggle(sh.id) : film && sh.state.status === 'pick' ? setTakes(sh.id) : setOpen({ sceneId: sc.id, shotId: sh.id }))}
                    />
                  ))}
                  {!film && !planning && !fb.filtering && (
                    <button className="wiz-panel wiz-panel-add" style={{ '--ratio': ratio(v.aspect) }} onClick={() => addShot(sc)}>
                      <span className="wiz-panel-frame">+</span>
                      <span className="small dim">Add a shot</span>
                    </button>
                  )}
                  {planning && !sc.shots.length && <div className="wiz-panel wiz-panel-ghost" style={{ '--ratio': ratio(v.aspect) }} />}
                </div>
              )}
            </div>
          )
        })
      )}
      {fb.selecting && <BulkBar film={film} shots={all.filter((s) => fb.selected.has(s.id))} previews={previews} onAll={() => fb.selectMany(v.scenes.flatMap((sc) => fb.shown(sc).map((s) => s.id)))} onFilm={filmPicked} onSketch={sketchPicked} onDelete={deletePicked} onClear={fb.clear} />}
      {film ? (
        <Foot back={() => setStep('board')} next={() => setStep('watch')} label="Next: watch it" disabled={!t.finished && !t.pick} hint={!t.finished && !t.pick ? 'Film a shot to watch it.' : ''} />
      ) : (
        <Foot back={() => setStep('cast')} next={() => setStep('film')} label="Next: film it" disabled={planning || !all.some((s) => s.prompt)} />
      )}
      {shotAt && <ShotDrawer v={v} sceneId={open.sceneId} sh={shotAt} act={act} characters={characters} face={face} openShot={openShot} toCreate={filmShotToCreate} toPreviz={filmShotToPreviz} openMuseWorkflow={openMuseWorkflow} openMuseBrowser={openMuseBrowser} openMuseLocal={openMuseLocal} film={film} previews={previews} fromSketch={fromSketch} onTakes={() => (setOpen(null), setTakes(shotAt.id))} onClose={() => setOpen(null)} />}
      {takesShot && <Takes v={v} sh={takesShot} act={act} onClose={() => setTakes(null)} onOpen={() => (setTakes(null), setOpen({ sceneId: v.scenes.find((s) => s.shots.some((x) => x.id === takesShot.id)).id, shotId: takesShot.id }))} />}
      {(animatic?.open || (animatic?.making && animatic.voice)) && <Animatic v={v} a={animatic} unvoiced={unvoiced} onVoice={() => playAnimatic(true)} onClose={() => setAnimatic(null)} />}
      {previz?.open && <Previz v={v} act={act} onClose={() => setPreviz(null)} />}
    </section>
  )
}

// A scene's coverage plan (Slate's twelve, by Sam Wasserman), its continuity check, and its grammar read
// (grammar.js: the 180° rule, eyelines, exits, pacing, the frame grid — then the writer's judgment pass).
function SceneTools({ v, sc, k, act, planning }) {
  const slate = useSlate()
  const [checking, setChecking] = useState(false)
  const c = sc.continuity
  const check = async () => {
    setChecking(true)
    await act(() => P().continuity(v.id, sc.id), (issues) => (issues?.length ? `${issues.length} continuity ${issues.length === 1 ? 'note' : 'notes'} on scene ${k + 1}.` : `Scene ${k + 1} reads clean.`))
    setChecking(false)
  }
  const [gramming, setGramming] = useState(false)
  const g = sc.grammar
  const gramCheck = async () => {
    setGramming(true)
    await act(() => P().grammar(v.id, sc.id), (r) => (r?.findings?.length ? `${r.findings.length} grammar ${r.findings.length === 1 ? 'note' : 'notes'} on scene ${k + 1}.` : `Scene ${k + 1} plays clean.`))
    setGramming(false)
  }
  const intentional = (x) => act(() => P().grammarOverride(v.id, sc.id, x.code, x.shots), 'Marked intentional — the grammar keeps quiet about it.')
  const plan = slate?.plans.find((p) => p.id === sc.coverage?.id)
  return (
    <>
      <div className="wiz-scene-tools">
        <label className="small dim" title={plan ? plan.description : 'How the scene is covered: the planner\'s own choice, or one of the coverage plans. Changing it plans the scene again.'}>
          Coverage{' '}
          <select value={sc.coverage?.id || ''} disabled={planning || !slate} aria-label={`Coverage for scene ${k + 1}`} onChange={(e) => act(() => P().coverage(v.id, sc.id, e.target.value || null), e.target.value ? 'Coverage set. Plan the changed scene to get its shots.' : 'Coverage set back to the planner\'s choice.')}>
            <option value="">The planner's choice</option>
            {['Shot Coverage', 'Angle Coverage', 'Story'].map((g) => (
              <optgroup key={g} label={g}>
                {(slate?.plans || [])
                  .filter((p) => p.group === g)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label} · {p.shots.length} shots
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
        <button className="link-btn mono small" disabled={checking || planning || sc.shots.filter((s) => s.prompt).length < 2} title="A script supervisor's read of the scene's shots: looks, wardrobe, props, light, time of day, screen sides and how each shot ends against the next" onClick={check}>
          {checking ? 'Checking continuity…' : 'Check continuity'}
        </button>
        <button className="link-btn mono small" disabled={gramming || planning || sc.shots.filter((s) => s.prompt).length < 2} title="The scene against film grammar: the 180° rule, eyelines, exits and entrances, pacing, the frame grid — then the writer's read of motivated camera, match-action, setup and payoff. Warnings, not rules: mark a break intentional and it stays quiet." onClick={gramCheck}>
          {gramming ? 'Reading the grammar…' : 'Check grammar'}
        </button>
      </div>
      {c && (
        <div className="wiz-continuity">
          {c.issues.length ? (
            c.issues.map((x, i) => (
              <div key={i} className="wiz-continuity-row">
                <span className={`mono small ${x.severity === 'error' ? 'pink' : 'dim'}`}>{x.severity === 'error' ? 'Fix' : 'Check'}</span>
                <span className="mono small dim">{x.shots.length ? `Shot ${x.shots.join(', ')}` : ''}</span>
                <span className="small">
                  {x.issue} <span className="dim">{x.fix}</span>
                </span>
              </div>
            ))
          ) : (
            <p className="small dim">Continuity reads clean.</p>
          )}
        </div>
      )}
      {g && (
        <div className="wiz-continuity" data-tour="scene-grammar">
          {g.findings.length ? (
            g.findings.map((x, i) => (
              <div key={i} className="wiz-continuity-row">
                <span className={`mono small ${x.level === 'warn' ? 'pink' : 'dim'}`}>{x.level === 'warn' ? 'Warn' : 'Idea'}</span>
                <span className="mono small dim">{x.shots?.length ? `Shot ${x.shots.join(', ')}` : ''}</span>
                <span className="small">
                  {x.issue} <span className="dim">{x.fix}</span>
                </span>
                <button className="link-btn mono small" title="I broke this on purpose — stop flagging it" onClick={() => intentional(x)}>
                  intentional
                </button>
              </div>
            ))
          ) : (
            <p className="small dim">The grammar reads clean.</p>
          )}
          {!!g.intentional?.length && (
            <p className="small dim">
              Broken on purpose: {g.intentional.map((x) => `${x.code}${x.note && x.note !== 'intentional' ? ` (${x.note})` : ''}`).join(', ')}
            </p>
          )}
        </div>
      )}
    </>
  )
}

// The animatic in a player: the storyboard as a film, with the lines, before anything is filmed.
function Animatic({ v, a, unvoiced, onVoice, onClose }) {
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wiz-animatic" role="dialog" aria-label="Animatic">
        <div className="modal-head">
          <h3>The animatic · {clock(a.seconds || 0)}</h3>
          <button className="lora-chip-x" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        {a.making ? (
          <p className="mono small busy">Saying the lines in your characters' voices, then making the animatic…</p>
        ) : (
          <video key={`${a.file}${a.at}`} src={`${fileUrl(a.file)}&t=${encodeURIComponent(a.at)}`} controls autoPlay style={{ aspectRatio: ratio(v.aspect) }} />
        )}
        <div className="modal-foot">
          <span className="small dim">
            {a.making ? '' : `${plural(a.shots || 0, 'shot')}, ${a.sketched} with sketches, ${a.voiced} with spoken lines. Too slow or too long? Change shot lengths on the board, then play it again.`}
          </span>
          {!a.making && unvoiced > 0 && (
            <button className="btn btn-small" onClick={onVoice}>
              Say the {plural(unvoiced, 'line')} in their voices
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

// The previz: the film watched from cheap drafts, like a film — each shot decided good, removed, or re-made.
// Removing marks the shot cut (out of the rough cut and the render sweeps; reversible on the board's drawer).
// Try again rewrites the shot's prompt from the note and drafts it afresh. Finalize finishes every surviving
// shot at full quality in one sweep — the identical takes at 2 MP + DLSS.
function Previz({ v, act, onClose }) {
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const cuts = v.scenes.flatMap((sc) => sc.shots.map((sh) => ({ sc, sh })).filter((x) => !x.sh.cut))
  const [at, setAt] = useState(0)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState('')
  const i = Math.min(at, Math.max(0, cuts.length - 1))
  const cur = cuts[i]
  const takeOf = (sh) => {
    const st = sh.state
    return st.final || (st.candidates?.length ? st.candidates.find((c) => c.n === st.picked) || st.candidates[0] : null)
  }
  const removed = v.scenes.reduce((n, sc) => n + sc.shots.filter((sh) => sh.cut).length, 0)
  const draftsLeft = cuts.filter((x) => !takeOf(x.sh) && ['ready', 'error'].includes(x.sh.state.status)).length
  const toFinish = cuts.filter((x) => x.sh.state.status === 'pick').length
  const go = (d) => setAt((a) => Math.max(0, Math.min(cuts.length - 1, a + d)))
  const decide = (fn, msg) => async () => {
    setBusy('…')
    await act(fn, msg)
    setBusy('')
  }
  const close = (e) => e.target === e.currentTarget && onClose()
  if (!cur)
    return (
      <div className="modal-backdrop" onPointerDown={close}>
        <div className="modal wiz-animatic" role="dialog" aria-label="Previz">
          <div className="modal-head">
            <h3>Previz · {v.name}</h3>
            <button className="lora-chip-x" aria-label="Close" onClick={onClose}>
              ×
            </button>
          </div>
          <p className="small dim">Every shot is removed from this film. Uncut one in a shot's drawer, then come back.</p>
        </div>
      </div>
    )
  const take = takeOf(cur.sh)
  const redoing = ['rendering', 'queued', 'speaking'].includes(cur.sh.state.status)
  return (
    <div className="modal-backdrop" onPointerDown={close}>
      <div className="modal wiz-animatic previz" role="dialog" aria-label="Previz">
        <div className="modal-head">
          <h3>Previz · {v.name}</h3>
          <span className="mono small dim">
            shot {i + 1} of {cuts.length} · {removed} removed
          </span>
          <button className="lora-chip-x" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        <p className="small dim previz-where">
          {cur.sc.location || cur.sc.heading} · {cur.sh.action}
          {cur.sh.line ? ` · “${cur.sh.line}”` : ''}
        </p>
        <div className="previz-stage" style={{ aspectRatio: ratio(v.aspect) }}>
          {redoing ? (
            <span className="mono small busy">Re-making this shot from your note…</span>
          ) : take ? (
            <video key={`${take.path || take.url}:${i}`} src={src(take)} autoPlay onEnded={() => go(1)} />
          ) : cur.sh.sketch ? (
            <>
              <img src={fileUrl(cur.sh.sketch)} alt="" />
              {cur.sh.voiceLine ? <audio autoPlay onEnded={() => go(1)}><source src={fileUrl(cur.sh.voiceLine.file)} /></audio> : null}
            </>
          ) : (
            <span className="mono small dim">No draft or sketch for this shot yet — draft it below.</span>
          )}
        </div>
        <div className="previz-decide">
          <button className="btn btn-small" disabled={!!busy} onClick={() => go(1)}>
            Good · next ▶
          </button>
          <button className="btn btn-small" disabled={!!busy} title="The shot leaves the film: out of the rough cut, the render sweeps, and the finalize" onClick={decide(() => P().editShot(v.id, cur.sc.id, cur.sh.id, { cut: true }), 'Removed from the film.')}>
            Remove ✕
          </button>
          <span className="previz-redo">
            <input value={note} placeholder="Try again — what's wrong? “she looks the wrong way”" onChange={(e) => setNote(e.target.value)} aria-label="Why this take is wrong" />
            <button
              className="btn btn-small"
              disabled={!!busy || !note.trim()}
              title="Rewrite the prompt from your note, then make a new draft of this shot"
              onClick={decide(async () => {
                await P().rework(v.id, cur.sc.id, cur.sh.id, { note: note.trim() })
                await P().render(v.id, cur.sh.id, { draft: true, previews: 1 })
              }, 'Re-making this shot from your note.').then(() => setNote(''))}
            >
              Try again ↻
            </button>
          </span>
        </div>
        <div className="modal-foot">
          <button className="btn btn-small" disabled={!!busy || !draftsLeft} title="One cheap draft for every shot that has a prompt but no take yet" onClick={decide(() => P().previzDrafts(v.id), (jobs) => `Drafting ${plural(jobs.length, 'shot')}.`)}>
            {draftsLeft ? `Draft the ${plural(draftsLeft, 'shot')} left` : 'Every shot has a draft'}
          </button>
          <span className="small dim">Watch it rough, decide, then:</span>
          <button
            className="btn btn-small btn-primary"
            disabled={!!busy || !toFinish}
            title="Finish every surviving shot at full quality — the identical takes, 2 MP + DLSS. Removed shots are never touched."
            onClick={decide(() => P().finalizeFilm(v.id), (r) => {
              const ok = r.filter((x) => x.job).length
              const bad = r.filter((x) => x.error).length
              return `Finishing ${plural(ok, 'shot')} at full quality${bad ? `; ${plural(bad, 'shot')} failed to start` : ''}.`
            })}
          >
            Finalize film · {plural(toFinish, 'shot')}
          </button>
        </div>
      </div>
    </div>
  )
}

function Panel({ v, sh, n, film, ch, face, onClick, picking = false, picked = false }) {
  const st = sh.state
  const [label, tone] = FILM_STATE[st.status] || FILM_STATE.draft
  const video = film && (st.final || (st.candidates?.length ? st.candidates.find((c) => c.n === st.picked) || st.candidates[0] : null))
  return (
    <button className={`wiz-panel ${film ? `film ${st.status}` : ''} ${picking ? 'picking' : ''} ${picked ? 'picked' : ''}`} style={{ '--ratio': ratio(v.aspect) }} onClick={onClick}>
      <span className="wiz-panel-frame">
        {picking && (
          <span className="wiz-panel-check" aria-hidden="true">
            {picked ? '✓' : ''}
          </span>
        )}
        {video ? (
          <video src={src(video)} muted loop playsInline preload="metadata" poster={sh.sketch ? fileUrl(sh.sketch) : undefined} onMouseEnter={(e) => e.target.play().catch(() => {})} onMouseLeave={(e) => e.target.pause()} />
        ) : sh.sketch ? (
          <img src={fileUrl(sh.sketch)} alt="" />
        ) : (
          <span className="wiz-panel-blank mono small">{sh.sketchSet ? 'Sketching…' : sh.prompt ? 'No sketch yet' : v.breakdown?.state === 'running' ? 'Planning…' : 'No prompt yet'}</span>
        )}
        <span className="wiz-panel-n">{n}</span>
        {sh.slot && <span className="wiz-panel-slot wiz-panel-cont">{sh.slot}</span>}
        <span className="wiz-panel-secs mono">{sh.seconds}s</span>
        {sh.continues && (
          <span className="wiz-panel-cont mono" title="Carries straight on from the shot before, as one unbroken take">
            ↳ one take
          </span>
        )}
        {sh.guidance && (
          <span className="wiz-panel-cont mono" title="Has a guidance video (rendered in Blender): Film it sends it as <Video 1> and follows its camera move and blocking">
            ◈ guidance
          </span>
        )}
        {ch && face(ch) && <img className="wiz-panel-face" src={fileUrl(face(ch))} alt={ch.name} title={ch.name} />}
        {film && <span className={`wiz-panel-state ${tone}`}>{st.status === 'pick' ? `${label} · ${st.candidates.length}` : label}</span>}
      </span>
      <span className="wiz-panel-action">{sh.action || <span className="dim">Say what happens.</span>}</span>
      {sh.line && (
        <span className="wiz-panel-line">
          <b>{nice(sh.speaker) || 'Someone'}:</b> “{sh.line}”
        </span>
      )}
    </button>
  )
}

// A shot opened from the board: what happens, the camera, the line and its length, plus its sketch and prompt.
function ShotDrawer({ v, sceneId, sh, act, characters, face, openShot, toCreate, toPreviz, openMuseWorkflow, openMuseBrowser, openMuseLocal, film, previews, fromSketch, onTakes, onClose }) {
  const [changed, setChanged] = useState(false)
  const slate = useSlate()
  const [working, setWorking] = useState('')
  const sc = v.scenes.find((s) => s.id === sceneId)
  const i = sc.shots.findIndex((s) => s.id === sh.id)
  const edit = (patch, text = true) => (text && setChanged(true), act(() => P().editShot(v.id, sceneId, sh.id, patch)))
  const st = sh.state
  const named = [...new Set([...v.cast.map((c) => c.as), ...sc.elements.filter((e) => e.type === 'dialogue').map((e) => e.who)])]
  // the writer may give the speaker in another case ("TESS"): show it as the script's name
  const speaker = sh.speaker ? named.find((s) => first(s) === first(sh.speaker)) || sh.speaker : ''
  const speakers = speaker && !named.includes(speaker) ? [...named, speaker] : named
  const busy = (what, fn) => async () => (setWorking(what), await fn(), setWorking(''))
  // the staging board, and the scene's last staged shot before this one (for the line between two people)
  const [board, setBoard] = useState(() => hasStage(sh.stage))
  const before = sc.shots.slice(0, i).reverse().find((s) => hasStage(s.stage))?.stage || null
  // the Shot Contract (contract.js / planner.js): direction summary, and the planner proposing beats from a brief
  const [planBrief, setPlanBrief] = useState('')
  const [proposal, setProposal] = useState(null)
  const planShot = async () => setProposal(await act(() => P().planShot(v.id, sceneId, sh.id, { brief: planBrief })))
  const usePlan = () => {
    const c = proposal.contract
    edit({ beats: c.beats, motion_style: c.motion_style, intent: c.intent, locks: c.locks }, false)
    setProposal(null)
  }
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="wiz-drawer" role="dialog" aria-label={`Shot ${i + 1}`}>
        <div className="wiz-drawer-head">
          <span className="wiz-scene-n">
            Scene {v.scenes.indexOf(sc) + 1} · Shot {i + 1}
          </span>
          <button className="lora-chip-x" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="wiz-drawer-frame" style={{ aspectRatio: ratio(v.aspect) }}>
          {film && st.final ? <video src={src(st.final)} controls preload="metadata" /> : sh.sketch ? <img src={fileUrl(sh.sketch)} alt="" /> : <span className="mono small dim">{sh.sketchSet ? 'Sketching…' : 'No sketch yet'}</span>}
        </div>
        {(changed || sh.sketchStale) && (
          <div className="wiz-drawer-note">
            <span className="small">{sh.sketchStale ? 'The sketch is from before the shot changed, so filming starts without it. Update the prompt and sketch to match?' : 'You changed the shot. Update its prompt and sketch to match?'}</span>
            <button
              className="btn btn-small btn-primary"
              disabled={!!working}
              onClick={busy('update', async () => {
                await act(() => P().writePrompt(v.id, sceneId, sh.id))
                await act(() => P().sketch(v.id, { shotIds: [sh.id] }))
                setChanged(false)
              })}
            >
              {working === 'update' ? 'Updating…' : 'Update them'}
            </button>
          </div>
        )}
        {sh.cut && (
          <div className="wiz-field">
            <span className="small dim">Removed from the film in Previz — out of the rough cut, the sweeps and the finalize.</span>{' '}
            <button className="link-btn mono small" onClick={() => edit({ cut: false }, false)}>
              Restore it
            </button>
          </div>
        )}
        <div className="wiz-field">
          <span className="wiz-field-head">
            <span className="mono small dim">Guidance video</span>
            <span style={{ display: 'flex', gap: 10 }}>
              <button
                className="link-btn mono small"
                title="Pick any video (a Blender render or any blocking reference): Film it sends it as <Video 1> and follows its camera move and blocking"
                onClick={async () => {
                  const files = await window.ivstudio.files.pick('video').catch((err) => (notify(err.message), []))
                  if (files?.[0]) act(() => P().setGuidance(v.id, sh.id, files[0]), 'Guidance video attached: Film it sends it as <Video 1>.')
                }}
              >
                {sh.guidance ? 'Replace' : 'Attach…'}
              </button>
              {sh.guidance && (
                <button className="link-btn mono small" title="Back to filming from the sketch and prompt" onClick={() => act(() => P().setGuidance(v.id, sh.id, null))}>
                  Remove
                </button>
              )}
            </span>
          </span>
          <span className="small dim" title={sh.guidance || ''}>
            {sh.guidance
              ? <>{String(sh.guidance).split(/[\\/]/).pop()} — Film it sends this as &lt;Video 1&gt; and follows its camera move and blocking.</>
              : <>None — Film it films from the sketch and prompt. Attach a Blender render or any blocking video to guide the camera and staging.</>}
          </span>
        </div>
        <div className="wiz-field">
          <span className="wiz-field-head">
            <span className="mono small dim">Direction</span>
            {(sh.intent || sh.beats?.length || sh.motion_style || sh.locks) && (
              <button className="link-btn mono small" title="Take the Shot Contract off this shot: it renders from its prompt alone" onClick={() => edit({ intent: null, locks: null, motion_style: null, beats: [] }, false)}>
                Clear
              </button>
            )}
          </span>
          {sh.intent || sh.beats?.length ? (
            <span className="small dim">
              {sh.intent?.purpose || 'No purpose written'}
              {sh.intent?.emotion?.start ? ` · ${sh.intent.emotion.start} → ${sh.intent.emotion.end}` : ''}
              {sh.intent?.role ? ` · ${sh.intent.role}` : ''}
              {sh.beats?.length ? ` · ${sh.beats.length} beats` : ''}
              {sh.motion_style ? ` · ${MOTION_STYLES[sh.motion_style]?.label || sh.motion_style}` : ''}
            </span>
          ) : (
            <span className="small dim">No contract yet — the shot renders from its prompt alone.</span>
          )}
          <span className="beat-actions plan-it">
            <input value={planBrief} placeholder="Direct it in plain words to plan its beats, motion and intent…" onChange={(e) => setPlanBrief(e.target.value)} aria-label="Directing brief for this shot" />
            <button className="btn btn-small" disabled={!!working || !planBrief.trim()} title="The planning assistant proposes a Shot Contract as a diff to approve — it fills gaps and never changes locked fields. The shot renders with it: compiled into its prompt, judged by the take review." onClick={busy('plan', planShot)}>
              {working === 'plan' ? 'Planning…' : 'Plan it'}
            </button>
          </span>
          {proposal && (
            <div className="plan-proposal">
              <p className="small">{proposal.reply}</p>
              <ul className="plan-diff">
                {proposal.changed.length ? (
                  proposal.changed.map((d, k) => (
                    <li key={k} className="small">
                      <span className="mono dim small">{d.where}</span> {d.before} → {d.after}
                    </li>
                  ))
                ) : (
                  <li className="small dim">The plan matches the shot's direction.</li>
                )}
              </ul>
              <div className="beat-actions">
                <button
                  className="btn btn-small"
                  disabled={!!working}
                  onClick={busy('apply', usePlan)}
                >
                  Use this plan
                </button>
                <button className="link-btn mono small" onClick={() => setProposal(null)}>
                  Dismiss
                </button>
              </div>
            </div>
          )}
        </div>
        <label className="wiz-field">
          <span className="mono small dim">What we see</span>
          <textarea rows={3} defaultValue={sh.action} placeholder="Tess lifts the bowl off the wheel and turns it in the light." onBlur={(e) => e.target.value !== sh.action && edit({ action: e.target.value })} />
        </label>
        <div className="wiz-field">
          <span className="wiz-field-head">
            <span className="mono small dim">Who stands where</span>
            <button className={`link-btn mono small ${board ? 'pink' : ''}`} onClick={() => setBoard(!board)}>
              {board ? 'Hide the board' : hasStage(sh.stage) ? 'Open the board' : 'Draw it on a board'}
            </button>
          </span>
          {board && <StageBoard stage={sh.stage} names={named} start={sh.characters} before={before} onChange={(stage) => edit({ stage })} />}
          {board && needsPrevis(sh.stage) && <span className="small dim">The camera arcs, so this shot films from a previs of the board: a grey clip of the move that H3 follows.</span>}
          <textarea key={`st${sh.staging}`} rows={2} defaultValue={sh.staging || ''} placeholder="Tess screen-left at the wheel, facing right; Theo in the doorway screen-right, looking at her." onBlur={(e) => e.target.value !== (sh.staging || '') && edit({ staging: e.target.value })} />
        </div>
        <label className="wiz-field">
          <span className="mono small dim">Camera</span>
          <input key={`cam${sh.camera}`} list="wiz-cameras" defaultValue={sh.camera} placeholder="Medium shot, static" onBlur={(e) => e.target.value !== sh.camera && edit({ camera: e.target.value })} />
          <datalist id="wiz-cameras">
            {CAMERAS.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
        <label className="wiz-field">
          <span className="mono small dim">How it ends (the next shot starts here)</span>
          <textarea rows={2} defaultValue={sh.ends || ''} placeholder="Tess holds the bowl in both hands, still screen-left, now looking at Theo." onBlur={(e) => e.target.value !== (sh.ends || '') && edit({ ends: e.target.value })} />
        </label>
        <label className="wiz-field">
          <span className="mono small dim">Instructions for the animator (included in Blender exports)</span>
          <textarea rows={3} defaultValue={sh.animatorNotes || ''} placeholder="Performance, timing, eye line, contacts and continuity notes." onBlur={(e) => e.target.value !== (sh.animatorNotes || '') && edit({ animatorNotes: e.target.value })} />
        </label>
        <div className="wiz-field-row">
          <label className="wiz-field">
            <span className="mono small dim">Who speaks</span>
            <select value={speaker} onChange={(e) => edit({ speaker: e.target.value, ...(e.target.value ? {} : { line: '' }) })}>
              <option value="">No one</option>
              {speakers.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label className="wiz-field">
            <span className="mono small dim">Length · {sh.seconds} s</span>
            <input type="range" min={3} max={10} step={1} defaultValue={sh.seconds} onMouseUp={(e) => Number(e.target.value) !== sh.seconds && edit({ seconds: Number(e.target.value) }, false)} onKeyUp={(e) => Number(e.target.value) !== sh.seconds && edit({ seconds: Number(e.target.value) }, false)} />
          </label>
          <label className="wiz-field wiz-seed" title="The same seed films the same takes again. Empty: a new one each time.">
            <span className="mono small dim">Seed</span>
            <input type="number" min={0} key={`seed${sh.seed ?? ''}`} defaultValue={sh.seed ?? ''} placeholder="New each time" onBlur={(e) => String(e.target.value) !== String(sh.seed ?? '') && edit({ seed: e.target.value === '' ? null : Number(e.target.value) }, false)} />
          </label>
        </div>
        {speaker && (
          <label className="wiz-field">
            <span className="mono small dim">What {speaker} says</span>
            <input defaultValue={sh.line} placeholder="Exact words" onBlur={(e) => e.target.value !== sh.line && edit({ line: e.target.value })} />
          </label>
        )}
        <label className="wiz-field">
          <span className="mono small dim">Character in this shot</span>
          <select value={sh.character || 'none'} onChange={(e) => edit({ character: e.target.value })}>
            <option value="none">No character preset (anyone made up keeps their drawn face)</option>
            {characters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        {sh.voiceLine && (
          <div className="wiz-field">
            <span className="mono small dim">{sh.voiceLine.recorded ? `The line, recorded (${sh.voiceLine.recorded})` : `The line in ${characters.find((c) => c.id === sh.character)?.name.split(' ')[0] || 'their'}'s voice`}</span>
            <audio key={sh.voiceLine.file} src={fileUrl(sh.voiceLine.file)} controls preload="none" />
            <span className="wiz-line-again">
              {sh.voiceLine.heard != null && <span className="mono small dim">Heard: “{sh.voiceLine.heard}”</span>}
              {characters.find((c) => c.id === sh.character)?.voiceId && (
                <button className="link-btn mono small" disabled={!!working} onClick={busy('speak', () => act(() => P().speak(v.id, sh.id, { again: true }), 'A new take of the line. Film new takes to use it.'))}>
                  {working === 'speak' ? 'Saying it…' : sh.voiceLine.recorded ? 'Use their voice instead' : 'Say it again'}
                </button>
              )}
            </span>
          </div>
        )}
        {(speaker || sh.line) && (
          <span className="wiz-line-again">
            <button
              className="link-btn mono small"
              disabled={!!working}
              title="A recording of the line (your own voice, an actor, a take from elsewhere). The shot lip-syncs to it."
              onClick={busy('record', async () => {
                const files = await window.ivstudio.files.pick('audio')
                const file = (Array.isArray(files) ? files : [files]).filter(Boolean)[0]
                if (file) await act(() => P().useRecording(v.id, sh.id, file.path || file), (r) => `The recording is the line${r?.heard ? `: heard “${r.heard}”` : ''}. Film new takes to use it.`)
              })}
            >
              {working === 'record' ? 'Reading the recording…' : sh.voiceLine?.recorded ? 'Use another recording' : '♪ Use a recording of the line'}
            </button>
          </span>
        )}
        {i > 0 && (
          <label className="wiz-check small" title="This shot films on from the end of the shot before it, as one unbroken take: no cut. Film and pick the shot before first; this one is filmed as a single take.">
            <input type="checkbox" checked={!!sh.continues} onChange={(e) => edit({ continues: e.target.checked }, false)} /> Carry straight on from shot {i} (one unbroken take)
          </label>
        )}
        <details className="wiz-more">
          <summary className="mono small">The prompt H3 gets</summary>
          <textarea className="prompt" rows={9} defaultValue={sh.prompt} key={sh.prompt} onBlur={(e) => e.target.value !== sh.prompt && edit({ prompt: e.target.value }, false)} />
          <PromptTools
            prompt={sh.prompt}
            writer={slate?.writer}
            disabled={!!working}
            run={({ tool, note }) => act(() => P().rework(v.id, sceneId, sh.id, { tool, note }))}
            variants={() => P().variants(v.id, sceneId, sh.id)}
            onUse={(prompt, why) => act(() => P().setPrompt(v.id, sceneId, sh.id, prompt, why))}
            history={sh.history || []}
            onRestore={(index) => act(() => P().restorePrompt(v.id, sceneId, sh.id, index), 'The earlier prompt is back.')}
          />
        </details>
        {st.error && <p className="small pink">{st.error}</p>}
        <div className="wiz-drawer-acts">
          {film ? (
            <>
              {st.candidates?.length > 0 && (
                <button className="btn btn-small" onClick={onTakes}>
                  See the takes
                </button>
              )}
              {sh.prompt && !['rendering', 'finishing'].includes(st.status) && (
                <button className="btn btn-small btn-primary" onClick={() => act(() => P().render(v.id, sh.id, { previews, fromSketch }), `Filming ${previews} takes.`)}>
                  {sh.projectId ? 'Film new takes' : 'Film this shot'}
                </button>
              )}
              {sh.projectId && (
                <button className="link-btn mono small" onClick={() => openShot(sh.projectId)}>
                  Open in Shots ›
                </button>
              )}
            </>
          ) : (
            <>
              <button className="btn btn-small" disabled={!!working || !sh.action} onClick={busy('sketch', () => act(() => P().sketch(v.id, { shotIds: [sh.id] }), 'Sketching the panel.'))}>
                {sh.sketch ? 'Redraw the sketch' : 'Sketch it'}
              </button>
              <button className="btn btn-small" disabled={!!working || !sh.action} onClick={busy('prompt', () => act(() => P().writePrompt(v.id, sceneId, sh.id), 'Prompt rewritten.'))}>
                {working === 'prompt' ? 'Writing…' : sh.prompt ? 'Rewrite the prompt' : 'Write the prompt'}
              </button>
            </>
          )}
          <button className="btn btn-small" onClick={() => openMuseBrowser({ filmId: v.id, sceneId, shotId: sh.id })} title="Open this shot in ComfyUI’s real canvas, in your default browser.">ComfyUI ↗</button>
          <button className="btn btn-small" onClick={() => openMuseLocal({ filmId: v.id, sceneId, shotId: sh.id })} title="Open this shot in the CPU-only ComfyUI on this PC; no models or GPU needed.">Local ComfyUI ↗</button>
          <button className="btn btn-small" onClick={() => openMuseWorkflow({ filmId: v.id, sceneId, shotId: sh.id })} title="Edit this shot’s Muse Director workflow without starting RunPod.">Edit offline</button>
          {/* GitHub #35: every one of Create's controls for this shot; its takes come back here */}
          {(sh.prompt || (v.preproduction && (sh.action || sh.beats?.length))) && toCreate && !['rendering', 'finishing'].includes(st.status) && (
            <button
              className="btn btn-small wiz-to-create"
              disabled={!!working}
              title="Opens Create with everything Film it would use: references, character, LoRAs, length, shape, speed and seed. Change anything there; the takes come back to this storyboard."
              onClick={busy('create', async () => {
                const r = await act(() => P().createRequest(v.id, sh.id, { previews, fromSketch }))
                if (r?.projectId) toCreate(r)
              })}
            >
              {working === 'create' ? 'Getting it ready…' : 'Open in Create'}
            </button>
          )}
          {/* the same shot as a greybox previz: opens Previz prefilled from the story */}
          {sh.prompt && toPreviz && !['rendering', 'finishing'].includes(st.status) && (
            <button
              className="btn btn-small"
              disabled={!!working}
              title="Opens Previz with this shot prefilled: its words, length, shape and first frame. H3 films it as a cinematic greybox; a take you like is then made real."
              onClick={busy('previz', async () => {
                const r = await act(() => P().createRequest(v.id, sh.id, { previews, fromSketch }))
                if (r?.projectId) toPreviz(r)
              })}
            >
              {working === 'previz' ? 'Getting it ready…' : 'Previz this video'}
            </button>
          )}
          <span className="wiz-drawer-moves">
            <button className="link-btn mono small" disabled={i === 0} onClick={() => edit({ move: -1 }, false)}>
              ‹ Earlier
            </button>
            <button className="link-btn mono small" disabled={i === sc.shots.length - 1} onClick={() => edit({ move: 1 }, false)}>
              Later ›
            </button>
            <button className="link-btn mono small pink" onClick={async () => (await ask({ title: 'Remove this shot?', message: 'Anything filmed for it stays in Shots and the Library.', confirm: 'Remove it' })) && (await edit({ remove: true }, false), onClose())}>
              Remove
            </button>
          </span>
        </div>
      </div>
    </div>
  )
}

// A shot's takes side by side; picking one finishes it at 2 MP.
function Takes({ v, sh, act, onClose, onOpen }) {
  const st = sh.state
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wiz-takes" role="dialog" aria-label="Pick a take">
        <div className="modal-head">
          <h2>Pick a take</h2>
          <span className="small dim">{sh.action}</span>
        </div>
        <div className="wiz-takes-row">
          {(st.candidates || []).map((c) => (
            <figure key={c.n} className={st.picked === c.n ? 'on' : ''}>
              <video src={src(c)} controls loop playsInline preload="metadata" style={{ aspectRatio: ratio(v.aspect) }} />
              <button className="btn btn-primary" disabled={st.status === 'finishing'} onClick={() => act(() => P().finish(v.id, sh.id, c.n), `Finishing take ${c.n} in full quality.`).then(onClose)}>
                Use take {c.n}
              </button>
            </figure>
          ))}
        </div>
        <div className="modal-foot">
          <span className="small dim">None of them right? Open the shot to change it, say the line again or film new takes.</span>
          <span className="wiz-takes-acts">
            <button className="btn" onClick={onOpen}>
              Open the shot
            </button>
            <button className="btn" onClick={onClose}>
              Close
            </button>
          </span>
        </div>
      </div>
    </div>
  )
}

// ---------- 6 · Watch ----------
function Watch({ v, act, openEdit, setStep, notify }) {
  const shots = v.scenes.flatMap((s) => s.shots)
  const pieces = shots.map((sh) => {
    const st = sh.state
    const take = st.final || (st.candidates?.length ? st.candidates.find((c) => c.n === st.picked) || st.candidates[0] : null)
    return { sh, take, final: !!st.final }
  })
  const playable = pieces.filter((p) => p.take)
  const [at, setAt] = useState(0)
  const [exporting, setExporting] = useState(false)
  const cur = playable[at]
  const previewsOnly = playable.filter((p) => !p.final).length
  const cut = () => act(() => P().roughCut(v.id))
  async function exportFilm() {
    setExporting(true)
    try {
      const r = await P().roughCut(v.id)
      const file = await window.ivstudio.edits.export(r.editId)
      notify(`Saved ${file}`, 'info')
      window.ivstudio.files.reveal(file).catch(() => {})
    } catch (err) {
      notify(err.message)
    }
    setExporting(false)
  }
  if (!playable.length)
    return (
      <section className="wiz-page">
        <div className="wiz-working">
          <h2 className="wiz-q">Nothing filmed yet</h2>
          <p className="wiz-help">Film a few shots and they play here in order.</p>
          <button className="btn btn-primary" onClick={() => setStep('film')}>
            Go to Film it
          </button>
        </div>
      </section>
    )
  return (
    <section className="wiz-page wide">
      <div className="wiz-watch" style={{ '--ratio': ratio(v.aspect) }}>
        <video key={cur.take.path || cur.take.url} className="wiz-watch-video" src={src(cur.take)} autoPlay={at > 0} controls playsInline onEnded={() => at + 1 < playable.length && setAt(at + 1)} />
      </div>
      <div className="wiz-strip">
        {pieces.map((p) => {
          const k = playable.indexOf(p)
          return (
            <button key={p.sh.id} className={`wiz-strip-cell ${k === at ? 'on' : ''} ${p.take ? (p.final ? 'final' : 'preview') : 'missing'}`} style={{ flexGrow: p.sh.seconds }} disabled={!p.take} onClick={() => setAt(k)} title={p.sh.action}>
              {p.sh.sketch && <img src={fileUrl(p.sh.sketch)} alt="" />}
            </button>
          )
        })}
      </div>
      <p className="mono small dim">
        {playable.length} of {plural(shots.length, 'shot')} filmed · {clock(playable.reduce((n, p) => n + p.sh.seconds, 0))}
        {previewsOnly > 0 ? ` · ${plural(previewsOnly, 'shot')} still a quick preview: pick its take on Film it to finish it` : ''}
      </p>
      <div className="wiz-watch-acts">
        <button className="btn btn-primary" disabled={exporting} onClick={exportFilm}>
          {exporting ? 'Saving the film…' : 'Save the film as a video'}
        </button>
        <button
          className="btn"
          onClick={async () => {
            const r = await cut()
            if (r?.editId) openEdit(r.editId)
          }}
        >
          Fine-tune in the editor
        </button>
        <span className="small dim">The editor is where you add music, titles and trims.</span>
      </div>
      <Foot back={() => setStep('film')} />
    </section>
  )
}
