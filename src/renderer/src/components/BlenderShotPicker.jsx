import { useEffect, useMemo, useState } from 'react'
import { fileUrl } from './edit/model'

const SCENE_PAGE = 50
const SHOT_PAGE = 50
const textOf = (sc, sh) => `${sc.n}.${sh.n} ${sh.action} ${sh.camera} ${sh.speaker} ${sh.line} ${sh.animatorNotes}`.toLowerCase()

export default function BlenderShotPicker({ filmId, initialSceneId = null, acts = [], scenes, shotSel, setShotSel, importShotId, onImportShot, onSaveScene, onSaveShot, onUploadAudio, working }) {
  const [actId, setActId] = useState('')
  const [query, setQuery] = useState('')
  const [selectedOnly, setSelectedOnly] = useState(false)
  const [scenePage, setScenePage] = useState(0)
  const [shotPage, setShotPage] = useState(0)
  const [sceneId, setSceneId] = useState(null)
  const [handoffId, setHandoffId] = useState(null)
  const q = query.trim().toLowerCase()
  const actName = (id) => acts.find((a) => a.id === id)?.title || 'Unassigned'
  const sceneMatches = (sc) => !q || sc.heading.toLowerCase().includes(q) || sc.animatorNotes.toLowerCase().includes(q) || actName(sc.actId).toLowerCase().includes(q) || `scene ${sc.n}`.includes(q) || sc.shots.some((sh) => textOf(sc, sh).includes(q))
  const filteredScenes = useMemo(() => scenes.filter((sc) => (!actId || sc.actId === actId) && (!selectedOnly || sc.shots.some((sh) => shotSel.has(sh.id))) && sceneMatches(sc)), [scenes, actId, selectedOnly, shotSel, q, acts])
  const scenePages = Math.max(1, Math.ceil(filteredScenes.length / SCENE_PAGE))
  const visibleScenes = filteredScenes.slice(scenePage * SCENE_PAGE, scenePage * SCENE_PAGE + SCENE_PAGE)
  const scene = scenes.find((sc) => sc.id === sceneId) || null
  const shotMatches = (sh) => scene && (!q || sceneMatches({ ...scene, shots: [] }) || textOf(scene, sh).includes(q))
  const filteredShots = (scene?.shots || []).filter(shotMatches)
  const shotPages = Math.max(1, Math.ceil(filteredShots.length / SHOT_PAGE))
  const visibleShots = filteredShots.slice(shotPage * SHOT_PAGE, shotPage * SHOT_PAGE + SHOT_PAGE)
  const handoff = scene?.shots.find((sh) => sh.id === handoffId) || null
  const foundIds = filteredScenes.flatMap((sc) => sc.shots.map((sh) => sh.id))

  useEffect(() => {
    setScenePage(0)
    if (!filteredScenes.some((sc) => sc.id === sceneId)) setSceneId(filteredScenes[0]?.id || null)
  }, [actId, query, selectedOnly])
  useEffect(() => {
    const index = filteredScenes.findIndex((sc) => sc.id === initialSceneId)
    if (index < 0) return
    setScenePage(Math.floor(index / SCENE_PAGE))
    setSceneId(initialSceneId)
  }, [initialSceneId, scenes])
  useEffect(() => setScenePage((p) => Math.min(p, scenePages - 1)), [scenePages])
  useEffect(() => {
    setShotPage(0)
    setHandoffId(null)
  }, [sceneId, query])
  useEffect(() => setShotPage((p) => Math.min(p, shotPages - 1)), [shotPages])

  const toggleScene = (sc) =>
    setShotSel((cur) => {
      const next = new Set(cur)
      const all = sc.shots.length > 0 && sc.shots.every((sh) => next.has(sh.id))
      for (const sh of sc.shots) all ? next.delete(sh.id) : next.add(sh.id)
      return next
    })
  const toggleShot = (id) =>
    setShotSel((cur) => {
      const next = new Set(cur)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const selectScenePage = (on) =>
    setShotSel((cur) => {
      const next = new Set(cur)
      for (const sc of visibleScenes) for (const sh of sc.shots) on ? next.add(sh.id) : next.delete(sh.id)
      return next
    })
  const selectShotPage = (on) =>
    setShotSel((cur) => {
      const next = new Set(cur)
      for (const sh of visibleShots) on ? next.add(sh.id) : next.delete(sh.id)
      return next
    })

  return (
    <div className="blender-workspace">
      <div className="blender-workspace-head">
        <div><span className="blender-eyebrow">Production browser</span><h3>{filteredScenes.length.toLocaleString()} scenes · {foundIds.length.toLocaleString()} matching shots</h3></div>
        <div className="blender-workspace-actions">
          <button className="link-btn mono small" onClick={() => setShotSel(new Set(foundIds))}>Select found</button>
          <button className="link-btn mono small" onClick={() => setShotSel(new Set())}>Clear all</button>
        </div>
      </div>
      <div className="blender-filters">
        <label>Act<select value={actId} onChange={(e) => setActId(e.target.value)}><option value="">All acts</option>{acts.map((a, i) => <option key={a.id} value={a.id}>{a.title || `Act ${i + 1}`}</option>)}</select></label>
        <label className="blender-filter-search">Search<input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Scene, shot, dialogue, camera, note…" /></label>
        <label className="blender-selected-filter"><input type="checkbox" checked={selectedOnly} onChange={(e) => setSelectedOnly(e.target.checked)} /> Selected only</label>
      </div>
      <div className="blender-browser-grid">
        <section className="blender-scenes-panel">
          <div className="blender-panel-head"><span className="mono small dim">SCENES</span><span className="small dim">{scenePage * SCENE_PAGE + (visibleScenes.length ? 1 : 0)}–{scenePage * SCENE_PAGE + visibleScenes.length} of {filteredScenes.length}</span></div>
          <div className="blender-scene-table" role="list">
            {visibleScenes.map((sc) => {
              const picked = sc.shots.filter((sh) => shotSel.has(sh.id)).length
              const all = sc.shots.length > 0 && picked === sc.shots.length
              return (
                <div key={sc.id} className={`blender-browser-scene ${sceneId === sc.id ? 'active' : ''}`} role="listitem">
                  <input type="checkbox" checked={all} disabled={!sc.shots.length} ref={(el) => { if (el) el.indeterminate = picked > 0 && !all }} onChange={() => toggleScene(sc)} aria-label={`Select all shots in scene ${sc.n}`} />
                  <button className="blender-browser-scene-open" onClick={() => setSceneId(sc.id)}>
                    <span className="mono blender-browser-scene-n">S{String(sc.n).padStart(2, '0')}</span>
                    <span className="blender-browser-scene-copy"><strong>{sc.heading}</strong><span className="small dim">{actName(sc.actId)}</span></span>
                    <span className="mono small blender-browser-scene-count">{picked}/{sc.shots.length}</span>
                  </button>
                </div>
              )
            })}
            {!visibleScenes.length && <p className="small dim blender-empty">No scenes match these filters.</p>}
          </div>
          <div className="blender-pagination">
            <button className="btn btn-small" disabled={!scenePage} onClick={() => setScenePage((p) => p - 1)}>Previous</button>
            <span className="mono small dim">Page {scenePage + 1} / {scenePages}</span>
            <button className="btn btn-small" disabled={scenePage >= scenePages - 1} onClick={() => setScenePage((p) => p + 1)}>Next</button>
            <button className="link-btn small" onClick={() => selectScenePage(true)}>Page all</button>
            <button className="link-btn small" onClick={() => selectScenePage(false)}>Page none</button>
          </div>
        </section>
        <section className="blender-shots-panel">
          <div className="blender-panel-head"><span className="mono small dim">{scene ? `SCENE ${scene.n} SHOTS` : 'SHOTS'}</span><span className="small dim">{filteredShots.length} shots</span></div>
          {scene && <div className="blender-selected-scene"><div><strong>{scene.heading}</strong><span className="small dim"> · {actName(scene.actId)}</span></div><label className="small"><span className="dim">Scene animator instructions</span><textarea rows={2} defaultValue={scene.animatorNotes} placeholder="Continuity, set, lighting and direction for every shot…" onBlur={(e) => e.target.value !== scene.animatorNotes && onSaveScene(scene.id, { animatorNotes: e.target.value })} /></label></div>}
          <div className="blender-shot-table">
            {visibleShots.map((sh) => (
              <div key={sh.id} className={`blender-browser-shot ${shotSel.has(sh.id) ? 'selected' : ''}`}>
                <input type="checkbox" checked={shotSel.has(sh.id)} onChange={() => toggleShot(sh.id)} aria-label={`Select shot ${scene.n}.${sh.n}`} />
                {sh.sketch ? <img src={fileUrl(sh.sketch)} alt="" loading="lazy" /> : <span className="blender-shot-placeholder mono">{scene.n}.{sh.n}</span>}
                <button className="blender-browser-shot-copy" onClick={() => setHandoffId(handoffId === sh.id ? null : sh.id)}>
                  <strong>{scene.n}.{sh.n} · {sh.action || 'Untitled shot'}</strong>
                  <span className="small dim">{sh.seconds}s · {sh.camera || 'Camera not set'}</span>
                  {sh.line && <span className="small blender-shot-dialogue">{sh.speaker ? `${sh.speaker}: ` : ''}“{sh.line}”</span>}
                </button>
                <button className={`link-btn small ${importShotId === sh.id ? 'pink' : ''}`} title="Use this shot as the target for a manually rendered video" onClick={() => onImportShot(sh.id)}>{importShotId === sh.id ? 'Upload target' : 'Set upload target'}</button>
              </div>
            ))}
            {!visibleShots.length && <p className="small dim blender-empty">{scene ? 'No shots match these filters.' : 'Choose a scene to see its shots.'}</p>}
          </div>
          <div className="blender-pagination">
            <button className="btn btn-small" disabled={!shotPage} onClick={() => setShotPage((p) => p - 1)}>Previous</button>
            <span className="mono small dim">Page {shotPage + 1} / {shotPages}</span>
            <button className="btn btn-small" disabled={shotPage >= shotPages - 1} onClick={() => setShotPage((p) => p + 1)}>Next</button>
            <button className="link-btn small" onClick={() => selectShotPage(true)}>Page all</button>
            <button className="link-btn small" onClick={() => selectShotPage(false)}>Page none</button>
          </div>
        </section>
      </div>
      {handoff && (
        <section className="blender-handoff-editor">
          <div className="blender-panel-head"><span className="mono small">DIRECTION · SHOT {scene.n}.{handoff.n}</span><button className="link-btn small" onClick={() => setHandoffId(null)}>Close</button></div>
          <div className="blender-handoff-grid">
            <label className="wiz-field wide"><span className="mono small dim">Shot action</span><textarea rows={2} defaultValue={handoff.action} placeholder="What happens in this shot" onBlur={(e) => e.target.value !== handoff.action && onSaveShot(scene.id, handoff.id, { action: e.target.value })} /></label>
            <label className="wiz-field wide"><span className="mono small dim">Blocking / who stands where</span><textarea rows={2} defaultValue={handoff.staging} placeholder="Positions, entrances, exits and gestures" onBlur={(e) => e.target.value !== handoff.staging && onSaveShot(scene.id, handoff.id, { staging: e.target.value })} /></label>
            <label className="wiz-field"><span className="mono small dim">Camera</span><input defaultValue={handoff.camera} placeholder="Wide, slow push in" onBlur={(e) => e.target.value !== handoff.camera && onSaveShot(scene.id, handoff.id, { camera: e.target.value })} /></label>
            <label className="wiz-field"><span className="mono small dim">Speaker</span><input defaultValue={handoff.speaker} placeholder="Character name" onBlur={(e) => e.target.value !== handoff.speaker && onSaveShot(scene.id, handoff.id, { speaker: e.target.value })} /></label>
            <label className="wiz-field wide"><span className="mono small dim">Exact dialogue — shown as a Blender sequencer text strip</span><textarea key={`line:${handoff.line}`} rows={2} defaultValue={handoff.line} placeholder="The exact words spoken in this shot" onBlur={(e) => e.target.value !== handoff.line && onSaveShot(scene.id, handoff.id, { line: e.target.value })} /></label>
            <div className="wiz-field wide blender-audio-handoff"><span className="mono small dim">Dialogue audio — exported as a synced Blender sound strip</span>{handoff.voiceLine?.file && <audio key={handoff.voiceLine.file} src={fileUrl(handoff.voiceLine.file)} controls preload="none" />}<div><button className="btn btn-small" disabled={!!working} onClick={() => onUploadAudio(handoff)}>{working === `audio:${handoff.id}` ? 'Uploading…' : handoff.voiceLine ? 'Replace dialogue audio…' : 'Upload dialogue audio…'}</button><span className="small dim"> WAV, MP3, FLAC, M4A or OGG; up to 14 seconds.</span></div></div>
            <label className="wiz-field wide"><span className="mono small dim">Instructions for this shot’s animator</span><textarea rows={3} defaultValue={handoff.animatorNotes} placeholder="Performance, timing, eye line, contacts and continuity…" onBlur={(e) => e.target.value !== handoff.animatorNotes && onSaveShot(scene.id, handoff.id, { animatorNotes: e.target.value })} /></label>
          </div>
        </section>
      )}
    </div>
  )
}
