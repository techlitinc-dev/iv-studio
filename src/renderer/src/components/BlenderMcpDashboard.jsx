import { useEffect, useMemo, useState } from 'react'
import Stage from './Stage'
import { fileUrl } from './edit/model'

const B = () => window.ivstudio.blenderMcp
const P = () => window.ivstudio.productions
const LIVE = ['running', 'cancelling']
const STATUS = { pending: 'Pending', designing: 'Designing', building: 'Building', validating: 'Validating', rendering: 'Rendering', importing: 'Importing', ready: 'Ready', attached: 'Attached', error: 'Failed', paused: 'Paused', cancelled: 'Cancelled' }
const formatStatus = (s) => s?.replaceAll('_', ' ') || 'idle'
// the model behind Hermes sometimes sends a tool call without its name or required arguments — a model slip,
// not a broken scene; retries hand the error back as feedback and template mode avoids the model entirely
const MODEL_SLIP = /requires a 'name'|missing required argument|finished without creating a scene design/i

export default function BlenderMcpDashboard({ notify, go }) {
  const [films, setFilms] = useState([])
  const [filmId, setFilmId] = useState('')
  const [production, setProduction] = useState(null)
  const [actId, setActId] = useState('')
  const [scenePick, setScenePick] = useState('all')
  const [mode, setMode] = useState('template-designed')
  const [takes, setTakes] = useState(false)
  const [render, setRender] = useState(false)
  const [includeStoryboard, setIncludeStoryboard] = useState(true)
  const [operations, setOperations] = useState([])
  const [operationId, setOperationId] = useState(null)
  const [operation, setOperation] = useState(null)
  const [operationPage, setOperationPage] = useState(0)
  const [operationQuery, setOperationQuery] = useState('')
  const [operationStatus, setOperationStatus] = useState('')
  const [folders, setFolders] = useState(null)
  const [busy, setBusy] = useState('')
  const [renderingScene, setRenderingScene] = useState('')
  const [opFilm, setOpFilm] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [idea, setIdea] = useState('')
  const [hermes, setHermes] = useState({ installed: false, run: null })

  useEffect(() => {
    P().list().then((list) => {
      setFilms(list)
      if (list[0]) setFilmId((id) => id || list[0].id)
    }, (err) => notify(err.message))
    B().list({ limit: 50 }).then((items) => {
      setOperations(items)
      if (items[0]) setOperationId(items[0].id)
    }, (err) => notify(err.message))
    B().folders().then(setFolders, () => {})
    B().hermesStatus().then(setHermes, () => {})
    const off = B().onChanged((next) => {
      setOperation((current) => (current?.id === next.id ? next : current))
      setOperations((items) => [next, ...items.filter((item) => item.id !== next.id)].slice(0, 50))
    })
    const offHermes = B().onHermes((run) => setHermes((current) => ({ ...current, run })))
    return () => (off(), offHermes())
  }, [])

  useEffect(() => {
    setProduction(null)
    setActId('')
    setScenePick('all')
    if (!filmId) return
    P().get(filmId).then((film) => {
      setProduction(film)
      const firstAct = film.acts?.[0]?.id || ''
      setActId(firstAct)
      const firstScene = (film.scenes || []).find((sc) => !firstAct || sc.actId === firstAct)
      setScenePick(firstScene?.id || 'all')
    }, (err) => notify(err.message))
  }, [filmId])

  useEffect(() => {
    if (!operationId) return setOperation(null)
    let live = true
    const load = () => B().get(operationId).then((op) => live && setOperation(op), (err) => notify(err.message))
    load()
    const timer = setInterval(() => {
      if (live && LIVE.includes(operation?.status)) load()
    }, 1500)
    return () => ((live = false), clearInterval(timer))
  }, [operationId, operation?.status])

  useEffect(() => {
    setOpFilm(null)
    if (!operation?.filmId) return
    let live = true
    P().get(operation.filmId).then((film) => live && setOpFilm(film), () => {})
    return () => (live = false)
  }, [operation?.filmId])

  const statusFor = (sceneId) => (operations.some((op) => op.scenes?.some((scene) => scene.id === sceneId && ['ready', 'attached'].includes(scene.status))) ? 'built' : 'unbuilt')
  const actScenes = useMemo(() => (production?.scenes || []).filter((sc) => !actId || sc.actId === actId), [production, actId])
  const selected = useMemo(() => (scenePick === 'all' ? new Set(actScenes.map((sc) => sc.id)) : new Set(actScenes.some((sc) => sc.id === scenePick) ? [scenePick] : [])), [actScenes, scenePick])
  const pickedScene = scenePick === 'all' ? null : actScenes.find((sc) => sc.id === scenePick) || null
  const running = operation && LIVE.includes(operation.status)
  const anyRunning = operations.some((op) => LIVE.includes(op.status))
  const opGroups = useMemo(() => {
    const groups = new Map()
    for (const op of operations) {
      if (!groups.has(op.filmName)) groups.set(op.filmName, [])
      groups.get(op.filmName).push(op)
    }
    return [...groups.entries()]
  }, [operations])
  const opLabel = (op) => `${new Date(op.createdAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · ${op.completed}/${op.total} · ${formatStatus(op.status)}`
  const failedScenes = operation?.scenes.filter((s) => ['error', 'paused', 'cancelled', 'pending'].includes(s.status)) || []
  const operationScenes = useMemo(() => {
    const needle = operationQuery.trim().toLowerCase()
    return (operation?.scenes || []).filter((scene) => (!operationStatus || scene.status === operationStatus) && (!needle || `${scene.number} ${scene.heading} ${scene.id}`.toLowerCase().includes(needle)))
  }, [operation, operationQuery, operationStatus])
  const operationPages = Math.max(1, Math.ceil(operationScenes.length / 50))
  const visibleOperationScenes = operationScenes.slice(operationPage * 50, operationPage * 50 + 50)
  useEffect(() => setOperationPage(0), [operationId, operationQuery, operationStatus])
  useEffect(() => setOperationPage((page) => Math.min(page, operationPages - 1)), [operationPages])

  function pickAct(id) {
    setActId(id)
    const firstScene = (production?.scenes || []).find((sc) => !id || sc.actId === id)
    setScenePick(firstScene?.id || 'all')
  }
  function selectOperation(id) {
    setConfirmDelete(false)
    setOperationId(id)
  }
  async function deleteOperation() {
    if (!confirmDelete) {
      setConfirmDelete(true)
      setTimeout(() => setConfirmDelete(false), 4000)
      return
    }
    setConfirmDelete(false)
    try {
      const remaining = await B().delete(operationId)
      setOperations(remaining)
      setOperation(null)
      setOperationId(remaining[0]?.id || null)
      notify('Operation record deleted. Its .blend files and renders stay on disk.', 'info')
    } catch (err) {
      notify(err.message)
    }
  }
  async function start(overnight = false) {
    if (!selected.size) return notify('Pick at least one scene.')
    setBusy(overnight ? 'overnight' : 'build')
    try {
      const operation = await B().start(filmId, { sceneIds: [...selected], takes, render: overnight || render, includeStoryboard, mode, overnight })
      setOperation(operation)
      setOperationId(operation.id)
      notify(`${overnight ? 'Overnight queue' : 'Blender MCP'} started ${operation.total} scene${operation.total === 1 ? '' : 's'} (${mode}).`, 'info')
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy('')
    }
  }
  async function resume() {
    setBusy('resume')
    try {
      setOperation(await B().resume(operationId))
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy('')
    }
  }
  async function retryScene(sceneId) {
    setBusy('resume')
    try {
      setOperation(await B().resume(operationId, { sceneIds: [sceneId] }))
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy('')
    }
  }
  async function retrySceneAsTemplate(sceneId) {
    setBusy('resume')
    try {
      const next = await B().start(operation.filmId, { sceneIds: [sceneId], takes: !!operation.takes, render: !!operation.render, includeStoryboard: operation.includeStoryboard !== false, mode: 'template-designed' })
      setOperation(next)
      setOperationId(next.id)
      notify('Rebuilding that scene as a template (no Hermes) in a new operation.', 'info')
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy('')
    }
  }
  async function importRenders() {
    setBusy('import')
    try {
      const result = await B().import(operationId)
      notify(`${result.attached.length} clip${result.attached.length === 1 ? '' : 's'} attached${result.missed.length ? `; ${result.missed.length} unmatched` : ''}.`, 'info')
      setOperation(await B().get(operationId))
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy('')
    }
  }
  async function validateScenes() {
    setBusy('validate')
    try {
      await B().validate(operationId)
      setOperation(await B().get(operationId))
      notify('Blender opened and validated the generated scene files.', 'info')
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy('')
    }
  }
  async function renderScene(sceneId) {
    setRenderingScene(sceneId)
    try {
      const next = await B().renderScene(operationId, sceneId)
      setOperation(next)
      const scene = next.scenes.find((s) => s.id === sceneId)
      notify(`Scene rendered${scene?.attached?.length ? `; ${scene.attached.length} clip${scene.attached.length === 1 ? '' : 's'} attached as guidance` : ''}.`, 'info')
    } catch (err) {
      notify(err.message)
      setOperation(await B().get(operationId).catch(() => operation))
    } finally {
      setRenderingScene('')
    }
  }
  async function attachRender(shotId) {
    const file = await window.ivstudio.rebuild.pickVideo()
    if (!file) return
    try {
      const film = await P().setGuidance(operation.filmId, shotId, file)
      setOpFilm(film)
      notify(`Attached ${file.split(/[\\/]/).pop()} as the shot's guidance video: Open in Create and Film it send it as <Video 1> and H3 follows its camera move and blocking.`, 'info')
    } catch (err) {
      notify(err.message)
    }
  }
  async function clearGuidance(shotId) {
    try {
      setOpFilm(await P().setGuidance(operation.filmId, shotId, null))
    } catch (err) {
      notify(err.message)
    }
  }
  async function askHermes() {
    const text = idea.trim() || `Build scene files for ${production?.name || 'this film'}: ${selected.size} selected scenes. Do not render AI videos.`
    setBusy('hermes')
    try {
      const run = await B().hermes(text, { filmId, sceneIds: [...selected], shotIds: null, render, includeStoryboard })
      setHermes((current) => ({ ...current, run }))
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="blender-mcp-page flow-page">
      <Stage effect="burst" art="previz" title="Blender MCP" kicker="Scene operations, render handoff, and Hermes in one queue" back={go && { label: 'Blender', onClick: () => go('blender') }}>
        <p className="stage-note small">Build independent scene files, retry only what failed, and keep MCP exports separate from manual Blender work.</p>
      </Stage>
      <div className="blender-mcp-layout">
        <section className="blender-mcp-card blender-mcp-build">
          <div className="blender-panel-head"><span className="mono small dim">NEW BUILD</span><span className="small dim">Serial scene queue</span></div>
          <div className="blender-mcp-form">
            <label>Film<select value={filmId} onChange={(e) => setFilmId(e.target.value)} disabled={!!busy}>{films.map((f) => <option key={f.id} value={f.id}>{f.name} · {f.scenes} scenes</option>)}</select></label>
            <label>Act<select value={actId} onChange={(e) => pickAct(e.target.value)}>{(production?.acts || []).map((act, i) => <option key={act.id} value={act.id}>{act.title || `Act ${i + 1}`}</option>)}{!production?.acts?.length && <option value="">Act 1</option>}</select></label>
            <label>Scene<select value={scenePick} onChange={(e) => setScenePick(e.target.value)}>
              <option value="all">All scenes in this act ({actScenes.length})</option>
              {actScenes.map((sc) => <option key={sc.id} value={sc.id}>{`S${String((production?.scenes || []).indexOf(sc) + 1).padStart(2, '0')} · ${sc.heading || sc.location || 'Untitled scene'}${statusFor(sc.id) === 'built' ? ' · built' : ''}`}</option>)}
            </select></label>
            <label>Design mode<select value={mode} onChange={(e) => setMode(e.target.value)}><option value="template-designed">Template-designed · fast bulk</option><option value="agent-designed">Agent-designed · Hermes per scene</option></select></label>
            {mode === 'agent-designed' && !hermes.installed && <p className="small pink">Agent-designed mode needs Hermes — install it in Settings → Agents, or switch to Template-designed. Building now would fail every scene.</p>}
            <div className="blender-mcp-checks">
              <label><input type="checkbox" checked={takes} onChange={(e) => setTakes(e.target.checked)} /> Include linked takes</label>
              <label><input type="checkbox" checked={includeStoryboard} onChange={(e) => setIncludeStoryboard(e.target.checked)} /> Include approved beats</label>
              <label title="Off (the default): only the 3D Blender scene is built — render it yourself in Blender and attach the video per shot in the operation below, or render a scene later with its Render in Blender button."><input type="checkbox" checked={render} onChange={(e) => setRender(e.target.checked)} /> Render and attach shots</label>
            </div>
            {pickedScene && (
              <details className="blender-mcp-scene-choice selected"><summary className="small dim">{pickedScene.heading || pickedScene.location || 'Scene'} · {pickedScene.shots.length} shots · {pickedScene.shots.reduce((total, sh) => total + (Number(sh.seconds) || 0), 0)}s — scene and shot details</summary><div className="blender-mcp-scene-facts small"><p><strong>Location:</strong> {pickedScene.location || 'Not specified'} · <strong>Time:</strong> {pickedScene.time || 'Not specified'} · <strong>Act:</strong> {(production?.acts || []).find((act) => act.id === pickedScene.actId)?.title || 'Unassigned'}</p>{pickedScene.animatorNotes && <p><strong>Direction:</strong> {pickedScene.animatorNotes}</p>}{pickedScene.shots.map((sh, j) => <div key={sh.id} className="blender-mcp-shot-fact"><strong>{j + 1} · {sh.action || 'Untitled shot'}</strong><span>{sh.seconds}s · {sh.camera || 'No camera note'}</span>{sh.staging && <span>Blocking: {sh.staging}</span>}{sh.line && <span>{sh.speaker || 'Speaker'}: “{sh.line}”</span>}{sh.ends && <span>Ends: {sh.ends}</span>}</div>)}</div></details>
            )}
            <div className="blender-mcp-selection"><strong>{selected.size.toLocaleString()} scene{selected.size === 1 ? '' : 's'} selected</strong><span className="small dim">{scenePick === 'all' ? 'the whole act' : 'from the Scene dropdown'}</span></div>
            <div className="media-actions"><button className="btn btn-primary" disabled={!!busy || !selected.size || anyRunning || (mode === 'agent-designed' && !hermes.installed)} onClick={() => start(false)}>{busy === 'build' ? 'Starting…' : selected.size === 1 ? 'Build this scene' : 'Build selected scenes'}</button><button className="btn" disabled={!!busy || !selected.size || anyRunning || (mode === 'agent-designed' && !hermes.installed)} onClick={() => start(true)}>{busy === 'overnight' ? 'Queueing…' : 'Queue overnight'}</button></div>
            {anyRunning && <p className="small dim">A build queue is running — follow it under Operations. Building again unlocks when it finishes or is cancelled.</p>}
            <p className="small dim">Overnight renders and attaches previz, keeps the PC awake, resumes failed scenes independently, and leaves a contact-sheet report.</p>
          </div>
        </section>

        <section className="blender-mcp-card blender-mcp-operation">
          <div className="blender-panel-head"><span className="mono small dim">OPERATIONS</span><select value={operationId || ''} onChange={(e) => selectOperation(e.target.value)}><option value="">Choose an operation</option>{opGroups.map(([filmName, ops]) => <optgroup key={filmName} label={filmName}>{ops.map((op) => <option key={op.id} value={op.id}>{opLabel(op)}</option>)}</optgroup>)}</select>{operation && !running && <button className={`btn btn-small ${confirmDelete ? 'btn-danger' : ''}`} disabled={!!busy} title="Delete this operation's record and report. The exported .blend files and renders stay on disk; attached guidance videos keep working." onClick={deleteOperation}>{confirmDelete ? 'Really delete?' : 'Delete record'}</button>}</div>
          {operation ? (
            <div className="blender-mcp-operation-body">
              <div className="blender-mcp-operation-title"><div><span className={`blender-mcp-status ${operation.status}`}>{formatStatus(operation.status)}</span><h3>{operation.filmName}</h3><p className="small dim">{operation.id} · {operation.mode || 'template-designed'} · {operation.completed}/{operation.total} ready · {operation.failed} failed</p></div><div className="media-actions">{running && <button className="btn btn-small" onClick={() => B().cancel(operationId)}>Cancel queue</button>}{!running && failedScenes.length > 0 && <button className="btn btn-small btn-primary" disabled={!!busy} onClick={resume}>{busy === 'resume' ? 'Resuming…' : 'Resume failed / pending'}</button>}{!running && <button className="btn btn-small" disabled={!!busy} onClick={validateScenes}>{busy === 'validate' ? 'Validating…' : 'Validate scenes'}</button>}{!running && <button className="btn btn-small" disabled={!!busy} onClick={importRenders}>Import existing renders</button>}</div></div>
              {!running && failedScenes.length > 0 && (
                <div className="blender-mcp-failed-banner">
                  <div><strong>{failedScenes.length} of {operation.total} scene{failedScenes.length === 1 ? '' : 's'} failed</strong><span className="small dim">The {operation.completed} that succeeded stay untouched. A retry hands the scene's previous error back to the designer as feedback.</span></div>
                  <div className="media-actions">
                    <button className="btn btn-small btn-primary" disabled={!!busy} onClick={resume}>{busy === 'resume' ? 'Retrying…' : `Retry ${failedScenes.length === 1 ? 'it' : 'all failed'}`}</button>
                    {operation.mode === 'agent-designed' && <button className="btn btn-small" disabled={!!busy || failedScenes.length !== 1} title={failedScenes.length === 1 ? 'Rebuild the failed scene with the fast template designer instead of Hermes' : 'Use the per-scene Retry as template buttons below'} onClick={() => retrySceneAsTemplate(failedScenes[0].id)}>Retry as template</button>}
                  </div>
                </div>
              )}
              {operation.report && <section className="blender-mcp-report"><div className="blender-panel-head"><span className="mono small">MORNING CONTACT SHEET</span><button className="btn btn-small" onClick={() => B().openReport(operation.id)}>Open full report</button></div><div className="blender-mcp-report-grid">{operation.scenes.filter((scene) => scene.proof).slice(0, 12).map((scene) => <figure key={scene.id}><img src={fileUrl(scene.proof)} alt={`Scene ${scene.number} previz`} loading="lazy" /><figcaption>S{String(scene.number).padStart(2, '0')} · {scene.status}</figcaption></figure>)}</div><p className="small dim">{operation.report.successful} ready · {operation.report.failed} failed · successful scenes are preserved on retry.</p></section>}
              <div className="blender-mcp-operation-filters"><input type="search" value={operationQuery} onChange={(e) => setOperationQuery(e.target.value)} placeholder="Filter by scene, heading or ID" aria-label="Filter built scenes" /><select value={operationStatus} onChange={(e) => setOperationStatus(e.target.value)} aria-label="Filter built scenes by status"><option value="">All statuses</option>{Object.entries(STATUS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select><span className="small dim">{operationScenes.length.toLocaleString()} of {(operation.scenes.length || 0).toLocaleString()} scenes</span></div>
              <div className="blender-mcp-scene-operations">
                {visibleOperationScenes.map((scene) => (
                  <article key={scene.id} className={`blender-mcp-scene-operation ${scene.status}`}>
                    <div><span className="mono">S{String(scene.number).padStart(2, '0')}</span><strong>{scene.heading}</strong><span className={`blender-mcp-status ${scene.status}`}>{STATUS[scene.status] || scene.status}</span></div>
                    {scene.progress && <p className="small dim">{scene.progress.kind || 'working'} {scene.progress.i && scene.progress.total ? `${scene.progress.i}/${scene.progress.total}` : ''} {scene.progress.label || ''}</p>}
                    {scene.error && <pre className="blender-mcp-error">{scene.error}</pre>}
                    {MODEL_SLIP.test(scene.error || '') && <p className="small dim">The model behind Hermes sent an incomplete tool call — a model slip, not a broken scene. Retry hands the error back as feedback; if it keeps happening, retry as template or pick another Hermes model in Settings.</p>}
                    {scene.previousError && scene.previousError !== scene.error && <details className="small dim blender-mcp-previous-error"><summary>Previous error (sent to the designer as feedback on retry)</summary><pre className="blender-mcp-error">{scene.previousError}</pre></details>}
                    {!running && ['error', 'paused', 'cancelled'].includes(scene.status) && (
                      <div className="media-actions blender-mcp-scene-retry">
                        <button className="btn btn-small btn-primary" disabled={!!busy} onClick={() => retryScene(scene.id)}>{busy === 'resume' ? 'Retrying…' : 'Retry this scene'}</button>
                        {operation.mode === 'agent-designed' && <button className="btn btn-small" disabled={!!busy} title="Rebuild just this scene with the fast template designer instead of Hermes" onClick={() => retrySceneAsTemplate(scene.id)}>Retry as template</button>}
                      </div>
                    )}
                    {scene.warnings?.length > 0 && <p className="small pink">{scene.warnings.join(', ')}</p>}
                    <div className="blender-mcp-scene-files">
                      {scene.blendFiles?.map((file) => <button key={file} className="link-btn small" onClick={() => window.ivstudio.files.reveal({ path: file })}>{file.split(/[\\/]/).pop()}</button>)}
                      {scene.blendFiles?.length > 0 && <button className="link-btn small" title="Open the scene's .blend in Blender to work on or render it by hand" onClick={() => window.ivstudio.files.open(scene.blendFiles[0])}>Open in Blender</button>}
                      {scene.dir && <button className="link-btn small" onClick={() => window.ivstudio.files.reveal({ path: scene.dir })}>Open scene folder</button>}
                      {scene.renders?.map((render) => <button key={render.file} className="link-btn small" onClick={() => window.ivstudio.files.reveal({ path: render.file })}>Show render</button>)}
                      {scene.dir && !scene.renders?.length && !running && !['rendering', 'importing'].includes(scene.status) && (
                        <button className="link-btn small" disabled={!!renderingScene} onClick={() => renderScene(scene.id)} title="Render this built scene's shots in Blender and attach matching clips as guidance videos. Leave it unrendered if you render by hand — then attach your video per shot below.">{renderingScene === scene.id ? 'Rendering…' : 'Render in Blender'}</button>
                      )}
                    </div>
                    {(() => {
                      const opScene = opFilm?.scenes?.find((s) => s.id === scene.id)
                      if (!opScene?.shots?.length) return null
                      const guided = opScene.shots.filter((sh) => sh.guidance).length
                      return (
                        <details className="blender-mcp-attach">
                          <summary className="small dim">Manual render → shot guidance{guided ? ` · ${guided} of ${opScene.shots.length} attached` : ' · none attached'}</summary>
                          <div className="blender-mcp-attach-shots">
                            {opScene.shots.map((sh, j) => (
                              <div key={sh.id} className="blender-mcp-attach-shot small">
                                <span>{j + 1} · {sh.action || 'Untitled shot'}</span>
                                {sh.guidance ? (
                                  <span className="dim">{sh.guidance.split(/[\\/]/).pop()} <button className="link-btn small" onClick={() => clearGuidance(sh.id)}>Clear</button></span>
                                ) : (
                                  <button className="link-btn small" onClick={() => attachRender(sh.id)} title="Pick a video you rendered yourself (from any folder): it becomes this shot's guidance video — Open in Create and Film it send it as <Video 1> and H3 follows its camera move and blocking">Choose video…</button>
                                )}
                              </div>
                            ))}
                          </div>
                        </details>
                      )
                    })()}
                    {scene.proof && <details className="blender-mcp-proof"><summary className="small">Preview and validation</summary><div className="blender-mcp-review-frames">{(scene.proofs?.length ? scene.proofs : [scene.proof]).map((proof) => <img key={proof} src={fileUrl(proof)} alt={`Preview of ${scene.heading}`} loading="lazy" />)}</div>{scene.validation && <div className="small blender-mcp-validation"><p><strong>{scene.validation.working.objects.length} objects · {scene.validation.working.cameras.length} cameras · {scene.validation.working.people.length} character placeholders · {scene.validation.working.strips.length} working VSE strips</strong></p><p>Frames {scene.validation.working.frameStart}–{scene.validation.working.frameEnd} at {scene.validation.working.fps} fps · {scene.validation.working.shotCount} shots</p>{scene.validation.references.map((reference) => <p key={reference.name}>{reference.name}: frames {reference.frameStart}–{reference.frameEnd} · {reference.strips.length} reference strips</p>)}{scene.validation.working.sceneBrief && <details><summary>SCENE_BRIEF · story, set, camera, audio and continuity</summary><pre>{scene.validation.working.sceneBrief}</pre></details>}{scene.validation.working.sceneGuide && <details><summary>Technical scene guide</summary><pre>{scene.validation.working.sceneGuide}</pre></details>}</div>}</details>}
                  </article>
                ))}
              </div>
              <div className="blender-pagination"><button className="btn btn-small" disabled={!operationPage} onClick={() => setOperationPage((page) => page - 1)}>Previous</button><span className="mono small dim">Page {operationPage + 1} / {operationPages}</span><button className="btn btn-small" disabled={operationPage >= operationPages - 1} onClick={() => setOperationPage((page) => page + 1)}>Next</button></div>
            </div>
          ) : <p className="dim small blender-mcp-empty">No operation selected. Start a build or choose a previous one.</p>}
        </section>

        <section className="blender-mcp-card blender-mcp-hermes">
          <div className="blender-panel-head"><span className="mono small dim">HERMES FOR BLENDER</span><span className="small dim">{hermes.installed ? 'MCP connected' : 'Not installed'}</span></div>
          <div className="blender-mcp-hermes-body">
            <textarea rows={4} value={idea} onChange={(e) => setIdea(e.target.value)} placeholder="e.g. Build the bus stop scenes without rendering, then tell me which scene failed and resume only that one." />
            <div className="media-actions"><button className="btn btn-primary" disabled={!hermes.installed || busy === 'hermes' || hermes.run?.status === 'running'} onClick={askHermes}>{hermes.run?.status === 'running' ? 'Hermes is working…' : 'Ask Hermes to build'}</button>{hermes.run?.status === 'running' && <button className="btn btn-small" onClick={() => B().stopHermes()}>Stop Hermes</button>}</div>
            {hermes.run && <div className="blender-mcp-hermes-run"><strong>{hermes.run.name} · {hermes.run.status}</strong>{hermes.run.say && <p className="small">{hermes.run.say}</p>}<ol>{(hermes.run.steps || []).slice(-8).map((step, i) => <li key={`${step.id || step.tool}-${i}`} className={step.error ? 'pink' : ''}>{step.label || step.tool}{step.error ? ` · ${step.error}` : ''}</li>)}</ol>{(hermes.run.steps || []).some((step) => MODEL_SLIP.test(step.error || '')) && <p className="small dim">The model sent an incomplete tool call — a model slip, not a broken setup. Asking again usually gets past it; Template-designed mode avoids the model entirely.</p>}</div>}
          </div>
        </section>

        <section className="blender-mcp-card blender-mcp-folders">
          <div className="blender-panel-head"><span className="mono small dim">EXPORT FOLDERS</span></div>
          <p className="small"><strong>Manual Blender exports</strong><br /><span className="mono dim">{folders?.manualExports || 'blender/exports'}</span></p>
          <p className="small"><strong>MCP exports</strong><br /><span className="mono dim">{folders?.exports || 'blender/mcp-exports'}</span></p>
          <p className="small"><strong>Scene designs, assets and morning reports</strong><br /><span className="mono dim">{folders?.designs || 'blender/scene-designs'} · {folders?.reports || 'blender/mcp-reports'}</span></p>
          {folders && <div className="media-actions"><button className="btn btn-small" onClick={() => window.ivstudio.files.reveal({ path: folders.manualExports })}>Manual folder</button><button className="btn btn-small" onClick={() => window.ivstudio.files.reveal({ path: folders.exports })}>MCP folder</button><button className="btn btn-small" onClick={() => window.ivstudio.files.reveal({ path: folders.operations })}>Operation records</button></div>}
        </section>
      </div>
    </div>
  )
}
