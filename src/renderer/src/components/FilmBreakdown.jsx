import { useEffect, useState } from 'react'
import { clock, plural } from './filmkit'

// The production's Breakdown view (breakdown.js, production.md §3.2): every scene's elements — its setup
// (INT/EXT × place × time), who's in it, and the writer's props/wardrobe/VFX notes — then the stripboard:
// the scenes re-grouped by setup, dragged into the order an assistant director would schedule in, and the
// auto-plan that schedules setups back to back. Deterministic fields are instant and free; the writer pass
// is one call per changed scene and fills in as it goes.
const P = () => window.ivstudio.productions

function Chips({ items, tone = '' }) {
  if (!items?.length) return <span className="small dim">—</span>
  return (
    <span className="breakdown-chips">
      {items.map((x, i) => (
        <span key={i} className={`breakdown-chip ${tone}`}>
          {x}
        </span>
      ))}
    </span>
  )
}

export default function FilmBreakdown({ v, act, notify, goPlan }) {
  const [strips, setStrips] = useState(null)
  const [running, setRunning] = useState('') // '' | 'plain' | 'writer'
  const [start, setStart] = useState(() => new Date().toISOString().slice(0, 10))
  const [perDay, setPerDay] = useState(20)
  const [dragKey, setDragKey] = useState(null)
  const load = () => P().stripboard(v.id).then(setStrips, () => setStrips(null))
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v])
  const scenes = v.scenes || []
  const broken = scenes.filter((sc) => sc.breakdown).length
  const stale = scenes.filter((sc) => sc.breakdown && sc.breakdown.stale).length

  async function run(writer) {
    setRunning(writer ? 'writer' : 'plain')
    try {
      const r = await P().breakdown(v.id, { writer })
      notify(
        `Broke down ${r.done} scene${r.done === 1 ? '' : 's'}${r.skipped ? `, ${r.skipped} unchanged` : ''}${r.errors.length ? ` — ${r.errors.length} scene${r.errors.length === 1 ? '' : 's'} the writer couldn't read: ${r.errors[0]}` : ''}.`,
        r.errors.length ? 'error' : 'info'
      )
      load()
    } catch (err) {
      notify(err.message)
    } finally {
      setRunning('')
    }
  }
  async function saveOrder(keys) {
    await act(() => P().stripOrder(v.id, keys))
    load()
  }
  const move = (key, by) => {
    const keys = strips.map((s) => s.key)
    const i = keys.indexOf(key)
    const j = i + by
    if (i < 0 || j < 0 || j >= keys.length) return
    keys.splice(i, 1)
    keys.splice(j, 0, key)
    saveOrder(keys)
  }
  const dropOn = (targetKey) => {
    if (!dragKey || dragKey === targetKey) return
    const keys = strips.map((s) => s.key).filter((k) => k !== dragKey)
    keys.splice(keys.indexOf(targetKey), 0, dragKey)
    setDragKey(null)
    saveOrder(keys)
  }
  const autoPlan = () =>
    act(
      () => P().autoPlan(v.id, { start, perDay, by: 'stripboard' }),
      (p) => `Planned by setup: ${plural(p.scenes.flatMap((s) => s.shots).length, 'shot')} at ${perDay} a day, setups back to back.`
    ).then(goPlan)

  return (
    <div className="breakdown">
      <div className="filmplan-tools">
        <button className="btn btn-small btn-primary" disabled={!!running || !scenes.length} onClick={() => run(false)} title="Setup, cast and speakers for every scene, read off the script — instant, free">
          {running === 'plain' ? 'Breaking down…' : 'Break down'}
        </button>
        <button className="btn btn-small" disabled={!!running || !scenes.length} onClick={() => run(true)} title="Also asks the writer for props, wardrobe, VFX and a crew note per scene — one call per changed scene">
          {running === 'writer' ? 'Reading scenes…' : 'Break down with the writer'}
        </button>
        {stale > 0 && (
          <button className="link-btn mono small" disabled={!!running} onClick={() => run(false)} title="These scenes' scripts changed since their breakdown">
            {stale} stale — redo
          </button>
        )}
        <span className="mono small dim">
          {broken} of {plural(scenes.length, 'scene')} broken down
        </span>
      </div>

      <div className="breakdown-scenes">
        {scenes.map((sc, i) => {
          const b = sc.breakdown
          return (
            <section key={sc.id} className={`breakdown-scene ${b?.stale ? 'stale' : ''}`}>
              <div className="breakdown-scene-head">
                <span className="mono small pink">S{i + 1}</span>
                <span className="breakdown-scene-heading">{sc.heading || 'Untitled scene'}</span>
                {b ? (
                  <span className="breakdown-setup mono small" title="The setup: INT/EXT · place · time — scenes sharing one are scheduled back to back">
                    {b.label}
                  </span>
                ) : (
                  <span className="small dim">not broken down yet</span>
                )}
                {b?.stale && <span className="breakdown-stale mono small">script changed</span>}
              </div>
              {b && (
                <div className="breakdown-grid">
                  <div>
                    <span className="mono small dim">Cast</span>
                    <Chips items={b.cast} />
                  </div>
                  <div>
                    <span className="mono small dim">Props</span>
                    <Chips items={b.props} tone="prop" />
                  </div>
                  <div>
                    <span className="mono small dim">Wardrobe</span>
                    <Chips items={b.wardrobe} tone="ward" />
                  </div>
                  <div>
                    <span className="mono small dim">VFX</span>
                    <Chips items={b.vfx} tone="vfx" />
                  </div>
                  {b.notes && (
                    <div className="breakdown-notes">
                      <span className="mono small dim">Crew note</span>
                      <span className="small">{b.notes}</span>
                    </div>
                  )}
                </div>
              )}
            </section>
          )
        })}
      </div>

      <p className="mono label">The stripboard</p>
      <p className="small dim">The same scenes grouped by setup — the order to shoot them in, fewest company moves first. Drag a strip (or use the arrows) to re-order; the schedule follows.</p>
      {!strips?.length ? (
        <p className="small dim">No scenes yet.</p>
      ) : (
        <div className="breakdown-strips">
          {strips.map((s, i) => (
            <div key={s.key} className={`breakdown-strip ${dragKey === s.key ? 'dragging' : ''}`} draggable onDragStart={() => setDragKey(s.key)} onDragEnd={() => setDragKey(null)} onDragOver={(e) => e.preventDefault()} onDrop={() => dropOn(s.key)}>
              <span className="breakdown-strip-grip" aria-hidden="true">
                ⠿
              </span>
              <span className="breakdown-strip-order mono small dim">{i + 1}</span>
              <span className="breakdown-strip-label">
                <strong>{s.label}</strong>
                <span className="dim small">
                  {' '}
                  · {plural(s.scenes.length, 'scene')} · {plural(s.shots, 'shot')} · {clock(s.seconds)}
                </span>
              </span>
              <span className="breakdown-strip-scenes small dim">{s.scenes.map((x) => `S${x.index + 1}`).join(', ')}</span>
              <span className="breakdown-strip-move">
                <button className="link-btn mono small" disabled={i === 0} onClick={() => move(s.key, -1)} aria-label={`Move ${s.label} up`}>
                  ↑
                </button>
                <button className="link-btn mono small" disabled={i === strips.length - 1} onClick={() => move(s.key, 1)} aria-label={`Move ${s.label} down`}>
                  ↓
                </button>
              </span>
            </div>
          ))}
        </div>
      )}
      <div className="filmplan-tools breakdown-plan">
        <label className="mono small dim">
          From{' '}
          <input type="date" value={start} onChange={(e) => setStart(e.target.value)} aria-label="First day" />
        </label>
        <label className="mono small dim">
          <input className="filmplan-num" type="number" min={1} max={500} value={perDay} onChange={(e) => setPerDay(Number(e.target.value))} aria-label="Shots a day" /> shots a day
        </label>
        <button className="btn btn-small btn-primary" disabled={!scenes.some((sc) => sc.shots.length)} onClick={autoPlan} title="Every shot gets a day, setups back to back in stripboard order">
          ✦ Auto-plan by setup
        </button>
      </div>
    </div>
  )
}
