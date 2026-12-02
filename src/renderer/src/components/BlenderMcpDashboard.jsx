import { useEffect, useMemo, useState } from 'react'
import Stage from './Stage'
import { fileUrl } from './edit/model'

const B = () => window.ivstudio.blenderMcp
const P = () => window.ivstudio.productions
const LIVE = ['running', 'cancelling']
const STATUS = { pending: 'Pending', designing: 'Designing', building: 'Building', validating: 'Validating', rendering: 'Rendering', importing: 'Importing', ready: 'Ready', attached: 'Attached', error: 'Failed', paused: 'Paused', cancelled: 'Cancelled' }
const formatStatus = (s) => s?.replaceAll('_', ' ') || 'idle'

export default function BlenderMcpDashboard({ notify, go }) {
  const [films, setFilms] = useState([])
  const [filmId, setFilmId] = useState('')
  const [production, setProduction] = useState(null)
  const [selected, setSelected] = useState(() => new Set())
  const [actId, setActId] = useState('')
  const [sceneQuery, setSceneQuery] = useState('')
  const [sceneBuildStatus, setSceneBuildStatus] = useState('')
  const [page, setPage] = useState(0)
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
    setSelected(new Set())
    setActId('')
    setPage(0)
    if (!filmId) return
    P().get(filmId).then((film) => {
      setProduction(film)
      setSelected(new Set(film.scenes.map((sc) => sc.id)))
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

  const scenes = useMemo(() => {
    const needle = sceneQuery.trim().toLowerCase()
    const statusFor = (sceneId) => operations.some((op) => op.scenes?.some((scene) => scene.id === sceneId && ['ready', 'attached'].includes(scene.status))) ? 'built' : 'unbuilt'
    return (production?.scenes || []).filter((sc) => (!actId || sc.actId === actId) && (!needle || `${sc.heading} ${sc.location} ${sc.animatorNotes}`.toLowerCase().includes(needle)) && (!sceneBuildStatus || statusFor(sc.id) === sceneBuildStatus))
  }, [production, actId, sceneQuery, sceneBuildStatus, operations])
  const pages = Math.max(1, Math.ceil(scenes.length / 50))
  const visible = scenes.slice(page * 50, page * 50 + 50)
  const running = operation && LIVE.includes(operation.status)
  const failedScenes = operation?.scenes.filter((s) => ['error', 'paused', 'cancelled', 'pending'].includes(s.status)) || []
  const operationScenes = useMemo(() => {
    const needle = operationQuery.trim().toLowerCase()
    return (operation?.scenes || []).filter((scene) => (!operationStatus || scene.status === operationStatus) && (!needle || `${scene.number} ${scene.heading} ${scene.id}`.toLowerCase().includes(needle)))
  }, [operation, operationQuery, operationStatus])
  const operationPages = Math.max(1, Math.ceil(operationScenes.length / 50))
  const visibleOperationScenes = operationScenes.slice(operationPage * 50, operationPage * 50 + 50)
  useEffect(() => setOperationPage(0), [operationId, operationQuery, operationStatus])
  useEffect(() => setOperationPage((page) => Math.min(page, operationPages - 1)), [operationPages])

  function toggle(id) {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  function selectOperation(id) {
    setOperationId(id)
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
            <label>Act<select value={actId} onChange={(e) => { setActId(e.target.value); setPage(0) }}><option value="">All acts</option>{(production?.acts || []).map((act, i) => <option key={act.id} value={act.id}>{act.title || `Act ${i + 1}`}</option>)}</select></label>
            <label>Search scenes<input type="search" value={sceneQuery} onChange={(e) => { setSceneQuery(e.target.value); setPage(0) }} placeholder="Heading, location or direction" /></label>
            <label>Build status<select value={sceneBuildStatus} onChange={(e) => { setSceneBuildStatus(e.target.value); setPage(0) }}><option value="">Built and unbuilt</option><option value="unbuilt">Unbuilt only</option><option value="built">Built only</option></select></label>
            <label>Design mode<select value={mode} onChange={(e) => setMode(e.target.value)}><option value="template-designed">Template-designed · fast bulk</option><option value="agent-designed">Agent-designed · Hermes per scene</option></select></label>
            <div className="blender-mcp-checks">
              <label><input type="checkbox" checked={takes} onChange={(e) => setTakes(e.target.checked)} /> Include linked takes</label>
              <label><input type="checkbox" checked={includeStoryboard} onChange={(e) => setIncludeStoryboard(e.target.checked)} /> Include approved beats</label>
              <label><input type="checkbox" checked={render} onChange={(e) => setRender(e.target.checked)} /> Render and attach shots</label>
            </div>
            <div className="blender-mcp-selection"><strong>{selected.size.toLocaleString()} scenes selected</strong><span className="small dim">{scenes.length.toLocaleString()} matching scenes</span><button className="link-btn small" onClick={() => setSelected(new Set(scenes.map((sc) => sc.id)))}>Select filtered</button><button className="link-btn small" onClick={() => setSelected(new Set())}>Clear</button></div>
            <div className="blender-mcp-scene-list">
              {visible.map((sc, i) => (
                <article key={sc.id} className={`blender-mcp-scene-choice ${selected.has(sc.id) ? 'selected' : ''}`}>
                  <label><input type="checkbox" checked={selected.has(sc.id)} onChange={() => toggle(sc.id)} /><span className="mono">S{String(scenes.indexOf(sc) + 1).padStart(2, '0')}</span><span>{sc.heading || `Scene ${i + 1}`}</span><span className="dim small">{sc.shots.length} shots · {sc.shots.reduce((total, sh) => total + (Number(sh.seconds) || 0), 0)}s</span></label>
                  <details><summary className="small dim">Scene and shot details</summary><div className="blender-mcp-scene-facts small"><p><strong>Location:</strong> {sc.location || 'Not specified'} · <strong>Time:</strong> {sc.time || 'Not specified'} · <strong>Act:</strong> {(production?.acts || []).find((act) => act.id === sc.actId)?.title || 'Unassigned'}</p>{sc.animatorNotes && <p><strong>Direction:</strong> {sc.animatorNotes}</p>}{sc.shots.map((sh, j) => <div key={sh.id} className="blender-mcp-shot-fact"><strong>{scenes.indexOf(sc) + 1}.{j + 1} · {sh.action || 'Untitled shot'}</strong><span>{sh.seconds}s · {sh.camera || 'No camera note'}</span>{sh.staging && <span>Blocking: {sh.staging}</span>}{sh.line && <span>{sh.speaker || 'Speaker'}: “{sh.line}”</span>}{sh.ends && <span>Ends: {sh.ends}</span>}</div>)}</div></details>
                </article>
              ))}
            </div>
            <div className="blender-pagination"><button className="btn btn-small" disabled={!page} onClick={() => setPage((p) => p - 1)}>Previous</button><span className="mono small dim">Page {page + 1} / {pages}</span><button className="btn btn-small" disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)}>Next</button></div>
            <div className="media-actions"><button className="btn btn-primary" disabled={!!busy || !selected.size} onClick={() => start(false)}>{busy === 'build' ? 'Starting…' : 'Build selected scenes'}</button><button className="btn" disabled={!!busy || !selected.size} onClick={() => start(true)}>{busy === 'overnight' ? 'Queueing…' : 'Queue overnight'}</button></div>
            <p className="small dim">Overnight renders and attaches previz, keeps the PC awake, resumes failed scenes independently, and leaves a contact-sheet report.</p>
          </div>
        </section>

        <section className="blender-mcp-card blender-mcp-operation">
          <div className="blender-panel-head"><span className="mono small dim">OPERATIONS</span><select value={operationId || ''} onChange={(e) => selectOperation(e.target.value)}><option value="">Choose an operation</option>{operations.map((op) => <option key={op.id} value={op.id}>{op.filmName} · {op.completed}/{op.total} · {formatStatus(op.status)}</option>)}</select></div>
          {operation ? (
            <div className="blender-mcp-operation-body">
              <div className="blender-mcp-operation-title"><div><span className={`blender-mcp-status ${operation.status}`}>{formatStatus(operation.status)}</span><h3>{operation.filmName}</h3><p className="small dim">{operation.id} · {operation.mode || 'template-designed'} · {operation.completed}/{operation.total} ready · {operation.failed} failed</p></div><div className="media-actions">{running && <button className="btn btn-small" onClick={() => B().cancel(operationId)}>Cancel queue</button>}{!running && failedScenes.length > 0 && <button className="btn btn-small btn-primary" disabled={!!busy} onClick={resume}>{busy === 'resume' ? 'Resuming…' : 'Resume failed / pending'}</button>}{!running && <button className="btn btn-small" disabled={!!busy} onClick={validateScenes}>{busy === 'validate' ? 'Validating…' : 'Validate scenes'}</button>}{!running && <button className="btn btn-small" disabled={!!busy} onClick={importRenders}>Import existing renders</button>}</div></div>
              {operation.report && <section className="blender-mcp-report"><div className="blender-panel-head"><span className="mono small">MORNING CONTACT SHEET</span><button className="btn btn-small" onClick={() => B().openReport(operation.id)}>Open full report</button></div><div className="blender-mcp-report-grid">{operation.scenes.filter((scene) => scene.proof).slice(0, 12).map((scene) => <figure key={scene.id}><img src={fileUrl(scene.proof)} alt={`Scene ${scene.number} previz`} loading="lazy" /><figcaption>S{String(scene.number).padStart(2, '0')} · {scene.status}</figcaption></figure>)}</div><p className="small dim">{operation.report.successful} ready · {operation.report.failed} failed · successful scenes are preserved on retry.</p></section>}
              <div className="blender-mcp-operation-filters"><input type="search" value={operationQuery} onChange={(e) => setOperationQuery(e.target.value)} placeholder="Filter by scene, heading or ID" aria-label="Filter built scenes" /><select value={operationStatus} onChange={(e) => setOperationStatus(e.target.value)} aria-label="Filter built scenes by status"><option value="">All statuses</option>{Object.entries(STATUS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select><span className="small dim">{operationScenes.length.toLocaleString()} of {(operation.scenes.length || 0).toLocaleString()} scenes</span></div>
              <div className="blender-mcp-scene-operations">
                {visibleOperationScenes.map((scene) => (
                  <article key={scene.id} className={`blender-mcp-scene-operation ${scene.status}`}>
                    <div><span className="mono">S{String(scene.number).padStart(2, '0')}</span><strong>{scene.heading}</strong><span className={`blender-mcp-status ${scene.status}`}>{STATUS[scene.status] || scene.status}</span></div>
                    {scene.progress && <p className="small dim">{scene.progress.kind || 'working'} {scene.progress.i && scene.progress.total ? `${scene.progress.i}/${scene.progress.total}` : ''} {scene.progress.label || ''}</p>}
                    {scene.error && <pre className="blender-mcp-error">{scene.error}</pre>}
                    {scene.warnings?.length > 0 && <p className="small pink">{scene.warnings.join(', ')}</p>}
                    <div className="blender-mcp-scene-files">
                      {scene.blendFiles?.map((file) => <button key={file} className="link-btn small" onClick={() => window.ivstudio.files.reveal({ path: file })}>{file.split(/[\\/]/).pop()}</button>)}
                      {scene.dir && <button className="link-btn small" onClick={() => window.ivstudio.files.reveal({ path: scene.dir })}>Open scene folder</button>}
                      {scene.renders?.map((render) => <button key={render.file} className="link-btn small" onClick={() => window.ivstudio.files.reveal({ path: render.file })}>Show render</button>)}
                    </div>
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
            {hermes.run && <div className="blender-mcp-hermes-run"><strong>{hermes.run.name} · {hermes.run.status}</strong>{hermes.run.say && <p className="small">{hermes.run.say}</p>}<ol>{(hermes.run.steps || []).slice(-8).map((step, i) => <li key={`${step.id || step.tool}-${i}`} className={step.error ? 'pink' : ''}>{step.label || step.tool}{step.error ? ` · ${step.error}` : ''}</li>)}</ol></div>}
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
