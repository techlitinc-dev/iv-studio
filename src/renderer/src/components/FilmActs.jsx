import { Fragment, useEffect, useState } from 'react'
import { ask } from './Confirm'
import { clock, plural, statusOf, STATUS_COLOR } from './filmkit'

// The film's acts and scenes, managed from the one dashboard (production.md: a movie is acts → scenes →
// shots). Every act with its title, minutes, progress and scenes; scenes move between acts (they land at
// the act's end, so the story's order and the acts never disagree), reorder, open on the board. The
// treatment every scene is written from sits on top, and the day-out-of-days report (breakdown.js) below
// flips the schedule: each cast member and location against the days it works.
const P = () => window.ivstudio.productions

function DoodTable({ label, rows, empty }) {
  const [open, setOpen] = useState(null)
  if (!rows.length) return <p className="small dim">{empty}</p>
  return (
    <table className="mdash-table dood-table">
      <thead>
        <tr className="mono small dim">
          <th>{label}</th>
          <th>Days</th>
          <th>First</th>
          <th>Last</th>
          <th>Shots</th>
          <th>Acts</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <Fragment key={r.name}>
            <tr className="small dood-row" onClick={() => setOpen(open === r.name ? null : r.name)} title="Click for the days">
              <td>
                <span className="dood-caret">{open === r.name ? '▾' : '▸'}</span> {r.name}
              </td>
              <td>{r.dayCount}</td>
              <td className="dim">{r.first || '—'}</td>
              <td className="dim">{r.last || '—'}</td>
              <td>{r.shots}</td>
              <td className="dim">{r.sequences.join(', ')}</td>
            </tr>
            {open === r.name && (
              <tr className="dood-days-row">
                <td colSpan={6}>
                  <span className="breakdown-chips">
                    {r.days.map((d) => (
                      <span key={d.date} className="breakdown-chip" title={`${d.shots} shot${d.shots === 1 ? '' : 's'}`}>
                        {d.date.slice(5)} <span className="dim">×{d.shots}</span>
                      </span>
                    ))}
                  </span>
                </td>
              </tr>
            )}
          </Fragment>
        ))}
      </tbody>
    </table>
  )
}

function Dood({ productionId, notify }) {
  const [dood, setDood] = useState(null)
  const [tab, setTab] = useState('cast')
  useEffect(() => {
    const load = () => P().dood(productionId).then(setDood, (e) => notify(e.message))
    load()
    const off = P().onChanged((u) => u.id === productionId && load())
    return () => off?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productionId])
  if (!dood) return null
  const empty = !dood.cast.length && !dood.locations.length
  return (
    <section className="feat-dood">
      <p className="mono label">Day out of days</p>
      {empty ? (
        <p className="small dim">No planned shots yet — schedule the film (Plan, or Breakdown → Auto-plan by setup) and the days each cast member and location works show up here.</p>
      ) : (
        <>
          <div className="dood-tabs">
            <button className={`btn btn-small ${tab === 'cast' ? 'btn-primary' : ''}`} onClick={() => setTab('cast')}>
              Cast ({dood.cast.length})
            </button>
            <button className={`btn btn-small ${tab === 'locations' ? 'btn-primary' : ''}`} onClick={() => setTab('locations')}>
              Locations ({dood.locations.length})
            </button>
            {dood.unscheduled > 0 && <span className="small dim">{dood.unscheduled} scene{dood.unscheduled === 1 ? ' has' : 's have'} shots without a date — they count once planned.</span>}
          </div>
          {tab === 'cast' ? <DoodTable label="Cast member" rows={dood.cast} empty="No cast found in the scenes yet." /> : <DoodTable label="Location" rows={dood.locations} empty="No locations found in the scenes yet." />}
        </>
      )}
    </section>
  )
}

export default function FilmActs({ v, act, notify, goScene }) {
  const [acts, setActs] = useState(null)
  useEffect(() => setActs((v.acts || []).map((a) => ({ ...a }))), [v])
  if (!acts) return null
  const scenes = v.scenes || []
  const ofAct = (actId) => scenes.map((sc, i) => ({ sc, i })).filter(({ sc }) => sc.actId === actId)
  // where a new scene in this act goes: after the act's own last scene, else after the nearest previous
  // non-empty act's last scene, else before the next scene that exists at all
  const anchorFor = (actId) => {
    const own = ofAct(actId)
    if (own.length) return { sceneId: own[own.length - 1].sc.id }
    const ai = acts.findIndex((a) => a.id === actId)
    for (let k = ai - 1; k >= 0; k--) {
      const prev = ofAct(acts[k].id)
      if (prev.length) return { sceneId: prev[prev.length - 1].sc.id }
    }
    const next = scenes.find((sc) => sc.actId !== actId)
    return next ? { sceneId: next.id, before: true } : { sceneId: null }
  }
  const saveActs = (next) => act(() => P().setActs(v.id, next))
  const patchAct = (id, patch) => setActs(acts.map((a) => (a.id === id ? { ...a, ...patch } : a)))
  const stats = (list) => {
    const shots = list.flatMap(({ sc }) => sc.shots)
    const finished = shots.filter((sh) => statusOf(sh) === 'finished').length
    return { shots: shots.length, finished, seconds: shots.reduce((n, sh) => n + (Number(sh.seconds) || 0), 0) }
  }
  async function removeAct(a) {
    if (acts.length < 2) return notify('A film needs at least one act.')
    const n = ofAct(a.id).length
    if (!(await ask({ title: `Remove ${a.title}?`, message: n ? `Its ${plural(n, 'scene')} move into ${acts.find((x) => x.id !== a.id)?.title}.` : 'It has no scenes.', confirm: 'Remove the act' }))) return
    saveActs(acts.filter((x) => x.id !== a.id))
  }
  return (
    <div className="filmacts">
      <section className="filmacts-story">
        <p className="mono label">Story — the treatment every scene is written from</p>
        <textarea rows={4} defaultValue={v.story || ''} key={v.id} placeholder="What happens in the film, act by act. The writer reads this for every scene and shot it writes." onBlur={(e) => e.target.value !== (v.story || '') && act(() => P().update(v.id, { story: e.target.value }))} />
      </section>

      <p className="mono label">Acts &amp; scenes</p>
      <div className="filmacts-acts">
        {acts.map((a, ai) => {
          const list = ofAct(a.id)
          const st = stats(list)
          const pct = st.shots ? Math.round((st.finished / st.shots) * 100) : 0
          return (
            <section key={a.id} className="filmacts-act">
              <div className="filmacts-act-head">
                <span className="mono small dim">Act {ai + 1}</span>
                <input className="filmacts-act-title" value={a.title} aria-label={`Act ${ai + 1} title`} onChange={(e) => patchAct(a.id, { title: e.target.value })} onBlur={() => saveActs(acts)} />
                <input className="filmacts-act-min mono small" type="number" min="1" value={a.minutes} aria-label={`Act ${ai + 1} minutes`} onChange={(e) => patchAct(a.id, { minutes: e.target.value })} onBlur={() => saveActs(acts)} />
                <span className="mono small dim">min</span>
                <span className="filmacts-act-bar" title={`${st.finished} of ${st.shots} shots finished`}>
                  <span style={{ width: `${pct}%`, background: STATUS_COLOR.finished }} />
                </span>
                <span className="mono small dim">
                  {list.length} scenes · {st.shots} shots · {clock(st.seconds)}
                </span>
                <button className="link-btn mono small" onClick={() => removeAct(a)} disabled={acts.length < 2}>
                  remove
                </button>
              </div>
              {list.length === 0 && <p className="small dim filmacts-empty">No scenes in this act yet — assign some below, or add one.</p>}
              {list.map(({ sc, i }) => (
                <div key={sc.id} className="filmacts-scene">
                  <span className="mono small pink">S{i + 1}</span>
                  <button className="filmacts-scene-head" onClick={() => goScene?.(sc.id)} title="Open the scene on the board">
                    {sc.heading || 'Untitled scene'}
                    <span className="dim small">
                      {' '}
                      · {plural(sc.shots.length, 'shot')} · {clock(sc.shots.reduce((n, sh) => n + (Number(sh.seconds) || 0), 0))}
                    </span>
                  </button>
                  <span className="filmacts-scene-tools">
                    <select value={sc.actId} aria-label={`Act of scene ${i + 1}`} onChange={(e) => act(() => P().editScene(v.id, sc.id, { actId: e.target.value }))}>
                      {acts.map((x, xi) => (
                        <option key={x.id} value={x.id}>
                          Act {xi + 1}
                        </option>
                      ))}
                    </select>
                    <button className="link-btn mono small" disabled={i === 0} onClick={() => act(() => P().editScene(v.id, sc.id, { move: -1 }))} aria-label={`Move scene ${i + 1} up`}>
                      ↑
                    </button>
                    <button className="link-btn mono small" disabled={i === scenes.length - 1} onClick={() => act(() => P().editScene(v.id, sc.id, { move: 1 }))} aria-label={`Move scene ${i + 1} down`}>
                      ↓
                    </button>
                  </span>
                </div>
              ))}
              <button
                className="link-btn mono small filmacts-add-scene"
                onClick={() => {
                  const anchor = anchorFor(a.id)
                  act(() => P().editScene(v.id, anchor.sceneId, { add: true, actId: a.id, ...(anchor.before && { before: true }) }), 'Scene added.')
                }}
              >
                + Add a scene to {a.title}
              </button>
            </section>
          )
        })}
      </div>
      <button className="link-btn mono small" onClick={() => saveActs([...acts, { title: `Act ${acts.length + 1}`, minutes: 10 }])}>
        + Add an act
      </button>

      <Dood productionId={v.id} notify={notify} />
    </div>
  )
}
