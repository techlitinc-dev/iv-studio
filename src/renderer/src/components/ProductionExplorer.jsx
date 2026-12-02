import { useEffect, useMemo, useState } from 'react'
import { EXPLORER_FILTERS, SCENE_PAGE_SIZE, SHOT_PAGE_SIZE, explorerStats, filterScenes, groupByAct, pageOf, shotStatus } from './productionExplorer'
import { clock } from './filmkit'

function readState(filmId) {
  try {
    return JSON.parse(localStorage.getItem(`iv.productionExplorer:${filmId}`) || '{}')
  } catch {
    return {}
  }
}

export default function ProductionExplorer({
  film,
  sceneId,
  shotId,
  onSelect,
  onAddScene,
  onAddShot,
  renderActHeader,
  renderActFooter,
  renderSceneActions,
  renderShotActions,
  restoreSelection = true,
  showShots = true
}) {
  const acts = useMemo(() => film.acts || [], [film.acts])
  const initial = useMemo(() => readState(film.id), [film.id])
  const [query, setQuery] = useState(initial.query || '')
  const [status, setStatus] = useState(initial.status || 'all')
  const [actId, setActId] = useState(initial.actId || '')
  const [openActs, setOpenActs] = useState(() => new Set(initial.openActs || [])
  )
  const [internal, setInternal] = useState({ sceneId: initial.sceneId || null, shotId: initial.shotId || null })
  const [scenePage, setScenePage] = useState(initial.scenePage || 0)
  const [shotPage, setShotPage] = useState(0)
  const activeSceneId = sceneId ?? internal.sceneId
  const activeShotId = shotId ?? internal.shotId
  const activeScene = film.scenes.find((sc) => sc.id === activeSceneId) || null

  useEffect(() => {
    setQuery(initial.query || '')
    setStatus(initial.status || 'all')
    setActId(initial.actId || '')
    setOpenActs(new Set(initial.openActs || []))
    setInternal({ sceneId: initial.sceneId || null, shotId: initial.shotId || null })
    setScenePage(initial.scenePage || 0)
    setShotPage(0)
    if (restoreSelection && initial.sceneId && film.scenes.some((sc) => sc.id === initial.sceneId)) {
      const scene = film.scenes.find((sc) => sc.id === initial.sceneId)
      onSelect?.(scene.id, scene.shots.some((sh) => sh.id === initial.shotId) ? initial.shotId : scene.shots[0]?.id || null)
    }
  }, [film.id])

  const filtered = useMemo(() => filterScenes(film.scenes, { query, status, actId, acts }), [film.scenes, query, status, actId, acts])
  const paged = useMemo(() => pageOf(filtered, scenePage, SCENE_PAGE_SIZE), [filtered, scenePage])
  const groups = useMemo(() => groupByAct(paged.items, acts), [paged.items, acts])

  useEffect(() => setScenePage(paged.page), [paged.page])
  useEffect(() => {
    if (!filtered.length || filtered.some((entry) => entry.sc.id === activeSceneId)) return
    const first = filtered[0].sc
    choose(first.id, first.shots[0]?.id || null)
  }, [filtered, activeSceneId])
  useEffect(() => setShotPage(0), [activeSceneId])
  useEffect(() => {
    if (activeSceneId && !film.scenes.some((sc) => sc.id === activeSceneId)) {
      const first = film.scenes[0]
      choose(first?.id || null, first?.shots[0]?.id || null)
    }
  }, [film.scenes, activeSceneId])
  useEffect(() => {
    try {
      localStorage.setItem(`iv.productionExplorer:${film.id}`, JSON.stringify({ query, status, actId, openActs: [...openActs], scenePage: paged.page, sceneId: activeSceneId, shotId: activeShotId }))
    } catch {}
  }, [film.id, query, status, actId, openActs, paged.page, activeSceneId, activeShotId])

  function choose(nextSceneId, nextShotId) {
    setInternal({ sceneId: nextSceneId, shotId: nextShotId })
    onSelect?.(nextSceneId, nextShotId)
  }

  function toggleAct(id) {
    setOpenActs((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const shots = activeScene?.shots || []
  const shotPages = pageOf(shots, shotPage, SHOT_PAGE_SIZE)
  useEffect(() => setShotPage(shotPages.page), [shotPages.page])

  return (
    <div className="px-explorer">
      <div className="px-filters">
        <input type="search" value={query} onChange={(e) => (setQuery(e.target.value), setScenePage(0))} placeholder="Scene, shot, dialogue, S500, 42.3…" aria-label="Search scenes and shots" />
        <div className="px-filter-row">
          <select value={actId} onChange={(e) => (setActId(e.target.value), setScenePage(0))} aria-label="Filter by act">
            <option value="">All acts</option>
            {acts.map((act, index) => <option key={act.id} value={act.id}>{act.title || `Act ${index + 1}`}</option>)}
          </select>
          <select value={status} onChange={(e) => (setStatus(e.target.value), setScenePage(0))} aria-label="Filter by production status">
            {EXPLORER_FILTERS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </div>
        <div className="px-filter-summary small dim"><span>{filtered.length.toLocaleString()} of {film.scenes.length.toLocaleString()} scenes</span>{onAddScene && <button className="link-btn small" onClick={onAddScene}>+ Scene</button>}</div>
      </div>

      <div className="px-scene-list" role="list" aria-label="Scenes">
        {groups.map((group, groupIndex) => {
          const open = openActs.has(group.act.id) || group.scenes.some((entry) => entry.sc.id === activeSceneId) || (groupIndex === 0 && !paged.items.some((entry) => entry.sc.id === activeSceneId) && openActs.size === 0)
          const stats = explorerStats(group.scenes)
          return (
            <section className="px-act" key={group.act.id || 'unassigned'}>
              {renderActHeader ? renderActHeader(group, { open, toggle: () => toggleAct(group.act.id), stats }) : (
                <button className="px-act-head" onClick={() => toggleAct(group.act.id)} aria-expanded={open}>
                  <span className="mono small">{open ? '▾' : '▸'} {group.act.title || 'Unassigned'}</span><span className="small dim">{stats.scenes} scenes · {stats.shots} shots</span>
                </button>
              )}
              {open && <div className="px-act-scenes">
                {group.scenes.map(({ sc, index }) => (
                  <div className={`px-scene-row ${activeSceneId === sc.id ? 'on' : ''}`} key={sc.id} role="listitem">
                    <button className="px-scene-open" onClick={() => choose(sc.id, sc.shots[0]?.id || null)}>
                      <span className="mono small px-scene-number">S{index + 1}</span>
                      <span className="px-scene-copy"><strong>{sc.heading || sc.location || 'Untitled scene'}</strong><span className="small dim">{sc.shots.length} shots{sc.stale ? ' · changed' : ''}</span></span>
                      {sc.shots.some((sh) => shotStatus(sh) === 'error') && <span className="px-warning" title="Scene has a rendering error">!</span>}
                    </button>
                    {renderSceneActions && <div className="px-scene-actions">{renderSceneActions(sc, index)}</div>}
                  </div>
                ))}
              </div>}
              {renderActFooter && renderActFooter(group)}
            </section>
          )
        })}
        {!filtered.length && <p className="small dim px-empty">No scenes match these filters.</p>}
      </div>

      <div className="px-pagination">
        <button className="btn btn-small" disabled={!paged.page} onClick={() => setScenePage((page) => page - 1)}>Previous</button>
        <label className="mono small dim">Page <input type="number" min="1" max={paged.pages} value={paged.page + 1} onChange={(e) => setScenePage(Math.min(paged.pages - 1, Math.max(0, Number(e.target.value) - 1)))} aria-label="Scene page" /> / {paged.pages}</label>
        <button className="btn btn-small" disabled={paged.page >= paged.pages - 1} onClick={() => setScenePage((page) => page + 1)}>Next</button>
        <span className="small dim">{paged.start}–{paged.end} of {paged.total}</span>
      </div>

      {showShots && activeScene && <section className="px-shots">
        <div className="px-shots-head"><span className="mono small dim">SHOTS · S{film.scenes.indexOf(activeScene) + 1}</span><span className="small dim">{shots.length} shots{onAddShot && <> · <button className="link-btn small" onClick={onAddShot}>+ Shot</button></>}</span></div>
        <div className="px-shot-list" role="list" aria-label={`Shots in scene ${film.scenes.indexOf(activeScene) + 1}`}>
          {shotPages.items.map((shot) => {
            const index = shots.indexOf(shot)
            return (
              <div className={`px-shot-row ${activeShotId === shot.id ? 'on' : ''}`} key={shot.id} role="listitem">
                <button className="px-shot-open" onClick={() => choose(activeScene.id, shot.id)}>
                  <span className="mono small">{index + 1}</span>
                  <span className="px-shot-copy"><strong>{shot.action || 'Untitled shot'}</strong><span className="small dim">{clock(shot.seconds)} · {shotStatus(shot)}{shot.camera ? ` · ${shot.camera}` : ''}</span></span>
                </button>
                {renderShotActions && renderShotActions(shot, index)}
              </div>
            )
          })}
          {!shots.length && <p className="small dim px-empty">No shots in this scene yet.</p>}
        </div>
        {shotPages.pages > 1 && <div className="px-pagination"><button className="btn btn-small" disabled={!shotPages.page} onClick={() => setShotPage((page) => page - 1)}>Previous</button><span className="mono small dim">Page {shotPages.page + 1} / {shotPages.pages}</span><button className="btn btn-small" disabled={shotPages.page >= shotPages.pages - 1} onClick={() => setShotPage((page) => page + 1)}>Next</button></div>}
      </section>}
    </div>
  )
}
