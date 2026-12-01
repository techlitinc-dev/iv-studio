import { useEffect, useMemo, useState } from 'react'
import { normalizeBeats } from '../../../service/storyOperations'
import { Cell } from './FilmBoard'
import { fileUrl } from './edit/model'

const P = () => window.ivstudio.productions
const S = () => window.ivstudio.storyboard
const OPS = () => window.ivstudio.story

function ModelPicker({ models, value, onChange }) {
  const families = (models?.families || []).filter((family) => family.ready && family.models?.length)
  return (
    <label className="sb-field">
      <span className="mono small dim">Image model</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {!families.length && <option value="">No ready image models</option>}
        {families.map((family) => (
          <optgroup key={family.id} label={`${family.label}${family.remote ? ' · cloud' : ''}`}>
            {family.models.map((model) => <option key={model} value={model}>{model.split(/[\\/]/).pop()}</option>)}
          </optgroup>
        ))}
      </select>
      <span className="small dim">Reference draft · one image per beat · no finishing</span>
    </label>
  )
}

function BeatEditor({ film, shot, sceneId, beats, selectedBeatId, onSelect, onOperation }) {
  return (
    <div className="sb-beats">
      <div className="sb-section-head">
        <div><span className="mono small dim">BEAT TIMELINE</span><span className="small dim"> · {shot.seconds}s · 24 fps · {beats.length}/5</span></div>
        <button className="btn btn-small" disabled={beats.length >= 5} onClick={() => onOperation({ type: 'add_beat', sceneId, shotId: shot.id })}>+ Add beat</button>
      </div>
      <div className="sb-track-labels mono small dim"><span>TIME / ACTION</span><span>CAMERA</span><span>SECONDARY MOTION</span><span>TOOLS</span></div>
      {beats.map((beat, index) => (
        <div className={`sb-beat ${selectedBeatId === beat.id ? 'on' : ''}`} key={beat.id} onClick={() => onSelect(beat.id)}>
          <div className="sb-beat-main">
            <div className="sb-beat-time mono small"><strong>{index + 1}</strong> {beat.fromFrame / 24}–{beat.toFrame / 24}s <span className="dim">{beat.toFrame - beat.fromFrame}f</span></div>
            <Cell area value={beat.action || ''} placeholder="What happens in this moment" onCommit={(value) => onOperation({ type: 'update_beat', sceneId, shotId: shot.id, beatId: beat.id, patch: { action: value } })} />
          </div>
          <div><Cell value={typeof beat.camera === 'string' ? beat.camera : ''} placeholder="Camera / framing" onCommit={(value) => onOperation({ type: 'update_beat', sceneId, shotId: shot.id, beatId: beat.id, patch: { camera: value } })} /></div>
          <div><Cell area value={beat.secondary_motion?.contact || beat.secondary_motion?.followThrough || beat.expression || ''} placeholder="Response and settling" onCommit={(value) => onOperation({ type: 'update_beat', sceneId, shotId: shot.id, beatId: beat.id, patch: { secondary_motion: { ...(beat.secondary_motion || {}), contact: value, intensity: beat.secondary_motion?.intensity ?? 1 } } })} /></div>
          <div className="sb-beat-tools">
            <button title="Move beat up" disabled={index === 0} onClick={(e) => (e.stopPropagation(), onOperation({ type: 'move_beat', sceneId, shotId: shot.id, beatId: beat.id, direction: -1 }))}>↑</button>
            <button title="Move beat down" disabled={index === beats.length - 1} onClick={(e) => (e.stopPropagation(), onOperation({ type: 'move_beat', sceneId, shotId: shot.id, beatId: beat.id, direction: 1 }))}>↓</button>
            <button title="Split beat" onClick={(e) => (e.stopPropagation(), onOperation({ type: 'split_beat', sceneId, shotId: shot.id, beatId: beat.id }))}>Split</button>
            <button title="Duplicate beat" onClick={(e) => (e.stopPropagation(), onOperation({ type: 'duplicate_beat', sceneId, shotId: shot.id, beatId: beat.id }))}>Copy</button>
            <button title="Remove beat" onClick={(e) => (e.stopPropagation(), onOperation({ type: 'remove_beat', sceneId, shotId: shot.id, beatId: beat.id }))}>×</button>
          </div>
        </div>
      ))}
    </div>
  )
}

export default function StoryBuilder({ notify, filmShotToCreate, openAnimator, go }) {
  const [films, setFilms] = useState([])
  const [filmId, setFilmId] = useState('')
  const [film, setFilm] = useState(null)
  const [board, setBoard] = useState(null)
  const [models, setModels] = useState(null)
  const [model, setModel] = useState('')
  const [sceneId, setSceneId] = useState(null)
  const [shotId, setShotId] = useState(null)
  const [beatId, setBeatId] = useState(null)
  const [busy, setBusy] = useState('')
  const [planBrief, setPlanBrief] = useState('')
  const [proposal, setProposal] = useState(null)

  const loadBoard = (id = filmId) => id && S().get(id).then(setBoard, (e) => notify(e.message))
  const load = async (id = filmId) => {
    if (!id) return
    try {
      const [f, b] = await Promise.all([P().get(id), S().get(id)])
      setFilm(f)
      setBoard(b)
      const scene = f.scenes.find((sc) => sc.id === sceneId) || f.scenes[0]
      const shot = scene?.shots.find((sh) => sh.id === shotId) || scene?.shots[0]
      setSceneId(scene?.id || null)
      setShotId(shot?.id || null)
      setBeatId((current) => shot?.beats?.some((beat) => beat.id === current) ? current : shot?.beats?.[0]?.id || null)
    } catch (e) { notify(e.message) }
  }

  useEffect(() => {
    P().list().then((list) => {
      setFilms(list)
      if (list[0]) setFilmId((id) => id || list[0].id)
    }, (e) => notify(e.message))
    S().models().then((status) => {
      setModels(status)
      const zimage = status.families?.find((f) => f.id === 'zimage' && f.ready && f.models.length)
      const first = status.families?.find((f) => f.ready && f.models.length)
      setModel((current) => current || zimage?.models[0] || first?.models[0] || '')
    }, (e) => notify(e.message))
  }, [])
  useEffect(() => { load() }, [filmId])
  useEffect(() => {
    const offProduction = P().onChanged((event) => event.id === filmId && load())
    const offBoard = S().onChanged(() => loadBoard())
    return () => (offProduction(), offBoard())
  }, [filmId, sceneId, shotId])

  const scene = film?.scenes.find((sc) => sc.id === sceneId)
  const shot = scene?.shots.find((sh) => sh.id === shotId)
  const beats = useMemo(() => shot ? normalizeBeats(shot) : [], [shot])
  const selectedBeat = beats.find((beat) => beat.id === beatId) || beats[0]
  const selectedImage = board?.images.find((item) => item.beatId === selectedBeat?.id)
  const counts = useMemo(() => (board?.images || []).reduce((out, item) => ({ ...out, [item.status]: (out[item.status] || 0) + 1 }), {}), [board])

  async function act(fn, success = null) {
    setBusy('work')
    try { const result = await fn(); if (success) notify(success, 'info'); return result } catch (e) { notify(e.message) } finally { setBusy('') }
  }
  const operation = (op) => act(() => OPS().operate(filmId, { ...op, expectedRevision: film.revision }))
  const editShot = (patch) => operation({ type: 'update_shot', sceneId, shotId, patch })
  const generate = () => act(async () => { await S().finalize(filmId); return S().generate(filmId, { model, megapixels: 1 }) }, 'Storyboard generation started.')
  const approveFinal = () => act(() => S().approve(filmId, { final: true }), 'Storyboard approved.')
  const approveImage = () => selectedBeat && act(() => S().approve(filmId, { beatId: selectedBeat.id }), 'Image approved.')
  const directVideo = () => act(async () => {
    if (!selectedBeat) return
    await S().useImage(filmId, selectedBeat.id)
    const request = await P().createRequest(filmId, shotId)
    filmShotToCreate(request)
  })
  const duration = (seconds) => operation({ type: 'duration', sceneId, shotId, seconds, policy: 'keep' })
  const plan = () => act(async () => setProposal(await P().planShot(filmId, sceneId, shotId, { brief: planBrief })))
  const acceptPlan = () => {
    if (!proposal?.contract) return
    const contract = proposal.contract
    act(() => OPS().operate(filmId, { type: 'update_shot', sceneId, shotId, expectedRevision: film.revision, patch: { beats: contract.beats, intent: contract.intent, locks: contract.locks, motion_style: contract.motion_style } }), 'AI plan applied as a new revision.')
    setProposal(null)
  }

  return (
    <div className="sb-page">
      <header className="sb-toolbar">
        <div><span className="mono small dim">STORY BUILDER</span><h2>{film?.name || 'Choose a film'}</h2></div>
        <label className="sb-film-select">Film <select value={filmId} onChange={(e) => setFilmId(e.target.value)}>{films.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
        <span className="small dim">{film ? `Revision ${film.revision || 1} · Saved` : ''}</span>
        <span className="sb-spacer" />
        <button className="btn btn-small" disabled={!shot || !!busy} onClick={directVideo}>Use image & generate video</button>
        <button className="btn btn-small btn-primary" disabled={!shot || !!busy} onClick={() => openAnimator(filmId, shotId)}>Animate in 3D</button>
        <button className="btn btn-small" disabled={!film || !!busy} onClick={() => go('blender')}>Export to Blender</button>
      </header>
      {!film && <p className="dim">Create a project first, then open it here.</p>}
      {film && (
        <>
          <div className="sb-grid">
            <aside className="sb-nav">
              <div className="sb-section-head"><span className="mono small dim">STORY</span><button className="link-btn small" onClick={() => act(() => P().editScene(filmId, sceneId || film.scenes.at(-1)?.id || null, { add: true }), 'Scene added.')}>+ Scene</button></div>
              {film.scenes.map((sc, sceneIndex) => (
                <div className="sb-scene" key={sc.id}>
                  <button className={`sb-scene-button ${sceneId === sc.id ? 'on' : ''}`} onClick={() => { setSceneId(sc.id); setShotId(sc.shots[0]?.id || null) }}><span className="mono small">S{sceneIndex + 1}</span> {sc.heading || sc.location}<span className="dim small"> · {sc.shots.length}</span></button>
                  {sceneId === sc.id && sc.shots.map((sh, i) => <button key={sh.id} className={`sb-shot-link ${shotId === sh.id ? 'on' : ''}`} onClick={() => setShotId(sh.id)}>{i + 1}. {sh.action || 'Untitled shot'}<span className="dim"> · {sh.seconds}s</span></button>)}
                  {sceneId === sc.id && <button className="link-btn small sb-add-shot" onClick={() => act(() => P().editShot(filmId, sc.id, sc.shots.at(-1)?.id || null, { add: true, action: '', seconds: 5 }), 'Shot added.')}>+ Shot</button>}
                </div>
              ))}
            </aside>
            <main className="sb-editor">
              {scene && <section className="sb-contract">
                <div className="sb-section-head"><span className="mono small dim">SCENE CONTRACT</span><span className="small dim">{scene.stale ? 'Changed since planning' : 'Current revision'}</span></div>
                <Cell value={scene.heading} onCommit={(value) => act(() => P().editScene(filmId, sceneId, { heading: value }))} />
              </section>}
              {shot && <>
                <section className="sb-shot-fields">
                  <label className="sb-field wide"><span className="mono small dim">Action</span><Cell area value={shot.action} onCommit={(value) => editShot({ action: value })} /></label>
                  <label className="sb-field"><span className="mono small dim">Camera</span><Cell value={shot.camera || ''} onCommit={(value) => editShot({ camera: value })} /></label>
                  <label className="sb-field"><span className="mono small dim">Ends with / handoff</span><Cell area value={shot.ends || ''} onCommit={(value) => editShot({ ends: value })} /></label>
                  <label className="sb-field"><span className="mono small dim">Speaker</span><Cell value={shot.speaker || ''} onCommit={(value) => editShot({ speaker: value })} /></label>
                  <label className="sb-field wide"><span className="mono small dim">Exact dialogue</span><Cell area value={shot.line || ''} onCommit={(value) => editShot({ line: value })} /></label>
                  <label className="sb-field"><span className="mono small dim">Seconds</span><Cell type="number" value={shot.seconds} onCommit={duration} /></label>
                  <label className="sb-field wide"><span className="mono small dim">H3 prompt</span><Cell area value={shot.prompt || ''} onCommit={(value) => editShot({ prompt: value })} /></label>
                </section>
                <section className="sb-ai-plan">
                  <div className="sb-ai-input"><input value={planBrief} placeholder="Direct this shot with AI: clarify the objective, action and reaction…" onChange={(e) => setPlanBrief(e.target.value)} /><button className="btn btn-small" disabled={!planBrief.trim() || !!busy} onClick={plan}>Propose plan</button></div>
                  {proposal && <div className="sb-proposal">
                    <p className="small">{proposal.reply}</p>
                    <ul>{proposal.changed.map((change, i) => <li key={i} className="small"><span className="mono dim">{change.where}</span> {change.before} → {change.after}</li>)}</ul>
                    {!proposal.changed.length && <p className="small dim">The proposal matches the current contract.</p>}
                    <div className="media-actions"><button className="btn btn-small btn-primary" onClick={acceptPlan}>Accept plan</button><button className="btn btn-small" onClick={() => setProposal(null)}>Discard</button></div>
                  </div>}
                </section>
                <BeatEditor film={film} shot={shot} sceneId={sceneId} beats={beats} selectedBeatId={selectedBeat?.id} onSelect={setBeatId} onOperation={operation} />
              </>}
              {!shot && <p className="dim">Add a shot to start directing this scene.</p>}
            </main>
            <aside className="sb-inspector">
              <div className="sb-section-head"><span className="mono small dim">STORYBOARD</span><span className="small dim">{board?.approved ? 'Approved' : 'Draft'}</span></div>
              <ModelPicker models={models} value={model} onChange={setModel} />
              <div className="sb-generation-actions">
                <button className="btn btn-small btn-primary" disabled={!model || board?.running || !!busy} onClick={generate}>{board?.running ? 'Generating…' : 'Finalize & generate missing'}</button>
                {board?.running && <button className="btn btn-small" onClick={() => act(() => S().cancel(filmId), 'Generation cancelled.')}>Cancel</button>}
                <button className="btn btn-small" disabled={!board?.images.some((i) => i.status === 'ready') || !!busy} onClick={approveFinal}>Approve storyboard</button>
              </div>
              <p className="small dim">{Object.entries(counts).map(([key, value]) => `${key} ${value}`).join(' · ') || 'No images yet'}</p>
              {selectedBeat && <div className="sb-selected-beat">
                <span className="mono small dim">SELECTED BEAT · {selectedBeat.fromFrame / 24}–{selectedBeat.toFrame / 24}s</span>
                {selectedImage?.file && selectedImage.status === 'ready' ? <img className="sb-image" src={fileUrl(selectedImage.file)} alt={selectedImage.action} /> : <div className="sb-image-empty">{selectedImage?.status || 'missing'}<span className="small dim">Generate this beat's reference image</span></div>}
                {selectedImage?.error && <p className="small pink">{selectedImage.error}</p>}
                {selectedImage?.stale && <p className="small pink">This image is from before the beat changed. Regenerate it before approval.</p>}
                <p className="small sb-prompt">{selectedImage?.prompt}</p>
                <div className="media-actions">
                  <button className="btn btn-small" disabled={selectedImage?.status !== 'ready' || !!busy} onClick={approveImage}>{selectedImage?.approved ? 'Approved' : 'Approve image'}</button>
                  <button className="btn btn-small" disabled={!model || board?.running || !!busy} onClick={() => act(() => S().generate(filmId, { model, beatIds: [selectedBeat.id], megapixels: 1 }), 'Regenerating this beat.')}>Regenerate beat</button>
                </div>
                <p className="small dim">{selectedImage?.model ? `Model: ${selectedImage.model}` : 'The selected model is recorded on every image.'}</p>
              </div>}
            </aside>
          </div>
          <footer className="sb-statusbar"><span>{shot ? `${scene?.heading || sceneId} / ${shot.id}${selectedBeat ? ` / ${selectedBeat.id}` : ''}` : 'No shot selected'}</span><span>{board?.running ? 'Storyboard worker running' : busy ? 'Saving…' : 'All changes saved through the production service'}</span></footer>
        </>
      )}
    </div>
  )
}
