import { useEffect, useMemo, useRef, useState } from 'react'
import { MOVEMENTS, normalizeFraming, PACES, SHOT_SIZES } from '../../../service/camera'
import { normalizeBeats } from '../../../service/storyOperations'
import { agentPromptFor, LANGUAGE_CHOICES } from '../../../service/agent-prompt'
import { CRAFT_STRUCTURES, DIRECTOR_PRESETS, MAX_STUDY_DIRECTORS, directorsOf } from '../../../service/director-craft'
import { Cell } from './FilmBoard'
import { ask } from './Confirm'
import { fileUrl } from './edit/model'

const P = () => window.ivstudio.productions
const S = () => window.ivstudio.storyboard
const OPS = () => window.ivstudio.story
const PP = () => window.ivstudio.preproduction

function ModelPicker({ models, value, onChange, uncensored }) {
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
        <optgroup label="RunPod cloud">
          <option value="runpod-h3">MiniMax H3 Image — the uncensored cloud GPU</option>
        </optgroup>
      </select>
      <span className="small dim">{uncensored ? 'Uncensored mode is on — every beat image is drawn by MiniMax H3 Image on your RunPod cloud.' : '3D previz style · one image per beat · the animator’s reference in Blender'}</span>
    </label>
  )
}

function beatCameraText(camera) {
  if (typeof camera === 'string') return camera
  if (!camera || typeof camera !== 'object') return ''
  const move = camera.movement ? [camera.speed && camera.movement !== 'static' ? PACES[camera.speed] || camera.speed : null, MOVEMENTS[camera.movement] || camera.movement].filter(Boolean).join(' ') : ''
  return [move, camera.motivation ? `motivated by ${camera.motivation}` : ''].filter(Boolean).join(', ')
}

function BeatEditor({ film, shot, sceneId, beats, selectedBeatId, onSelect, onOperation }) {
  return (
    <div className="sb-beats">
      {beats.map((beat, index) => (
        <div className={`sb-beat ${selectedBeatId === beat.id ? 'on' : ''}`} key={beat.id} onClick={() => onSelect(beat.id)}>
          <div className="sb-beat-rail">
            <strong>{index + 1}</strong>
            <span className="mono">{beat.fromFrame / 24}–{beat.toFrame / 24}s</span>
          </div>
          <div className="sb-beat-body">
            <div className="sb-beat-grid">
              <div className="sb-beat-main">
                <span className="sb-mini-label mono">Action</span>
                <Cell area value={beat.action || ''} placeholder="What happens in this moment" onCommit={(value) => onOperation({ type: 'update_beat', sceneId, shotId: shot.id, beatId: beat.id, patch: { action: value } })} />
              </div>
              <div className="sb-beat-camera">
                <span className="sb-mini-label mono">Camera</span>
                <select
                  aria-label={`Beat ${index + 1} framing`}
                  value={normalizeFraming(beat.framing) || ''}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => onOperation({ type: 'update_beat', sceneId, shotId: shot.id, beatId: beat.id, patch: { framing: e.target.value } })}
                >
                  <option value="">Framing: auto</option>
                  {Object.entries(SHOT_SIZES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
                <Cell value={beatCameraText(beat.camera)} placeholder="Camera movement" onCommit={(value) => onOperation({ type: 'update_beat', sceneId, shotId: shot.id, beatId: beat.id, patch: { camera: value } })} />
              </div>
              <div>
                <span className="sb-mini-label mono">Secondary motion</span>
                <Cell area value={beat.secondary_motion?.contact || beat.secondary_motion?.followThrough || beat.expression || ''} placeholder="Response and settling" onCommit={(value) => onOperation({ type: 'update_beat', sceneId, shotId: shot.id, beatId: beat.id, patch: { secondary_motion: { ...(beat.secondary_motion || {}), contact: value, intensity: beat.secondary_motion?.intensity ?? 1 } } })} />
              </div>
            </div>
            <div className="sb-beat-tools" onClick={(e) => e.stopPropagation()}>
              <button title="Move beat up" disabled={index === 0} onClick={() => onOperation({ type: 'move_beat', sceneId, shotId: shot.id, beatId: beat.id, direction: -1 })}>↑</button>
              <button title="Move beat down" disabled={index === beats.length - 1} onClick={() => onOperation({ type: 'move_beat', sceneId, shotId: shot.id, beatId: beat.id, direction: 1 })}>↓</button>
              <button title="Split beat" onClick={() => onOperation({ type: 'split_beat', sceneId, shotId: shot.id, beatId: beat.id })}>Split</button>
              <button title="Duplicate beat" onClick={() => onOperation({ type: 'duplicate_beat', sceneId, shotId: shot.id, beatId: beat.id })}>Copy</button>
              <button title="Remove beat" onClick={() => onOperation({ type: 'remove_beat', sceneId, shotId: shot.id, beatId: beat.id })}>×</button>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

function StorySettingsDialog({ film, busy, onClose, onSave, notify }) {
  const [projectType, setProjectType] = useState(film.projectType || 'film')
  const [minutes, setMinutes] = useState(String(+(film.targetSeconds / 60).toFixed(2)))
  const [episodeCount, setEpisodeCount] = useState(film.episodeCount || 1)
  const [episodeMinutes, setEpisodeMinutes] = useState(film.episodeSeconds ? String(+(film.episodeSeconds / 60).toFixed(2)) : '')
  const [productionLanguage, setProductionLanguage] = useState(film.productionLanguage || 'English')
  const [language, setLanguage] = useState(film.language || 'English')
  const [preset, setPreset] = useState(film.craft?.preset || '')
  const [directors, setDirectors] = useState(Array.isArray(film.craft?.directors) ? film.craft.directors : [])
  const [structure, setStructure] = useState(film.craft?.structure || '')
  const [additional, setAdditional] = useState((film.languages || []).filter((item) => item !== (film.language || 'English')).join(', '))
  const targetSeconds = Math.max(1, Math.round(Number(minutes) * 60) || film.targetSeconds)
  const episodeSeconds = projectType === 'series' && episodeMinutes ? Math.max(1, Math.round(Number(episodeMinutes) * 60)) : null
  const additionalLanguages = [...new Set(additional.split(/[,;\n]/).map((item) => item.trim()).filter((item) => item && item !== language))]
  const prompt = agentPromptFor(film, { projectType, targetSeconds, episodeCount: Number(episodeCount) || 1, episodeSeconds, productionLanguage, language, additionalLanguages, craft: { preset, directors, structure } })
  const plannedSeconds = film.scenes.flatMap((scene) => scene.shots).reduce((total, shot) => total + (Number(shot.seconds) || 0), 0)
  const save = () => onSave({ projectType, targetSeconds, episodeCount: Number(episodeCount) || 1, episodeSeconds, productionLanguage, language, languages: [language, ...additionalLanguages], craft: preset || directors.length || structure ? { preset: preset || null, directors, structure: structure || null } : null })
  return (
    <div className="modal-backdrop" onPointerDown={(event) => event.target === event.currentTarget && !busy && onClose()}>
      <div className="modal sb-settings" role="dialog" aria-modal="true" aria-label="Story settings and agent prompt">
        <div className="modal-head"><div><span className="mono small pink">STORY SETTINGS & AGENT PROMPT</span><h2>{film.name}</h2><span className="small dim">Target {Math.floor(targetSeconds / 60)}:{String(targetSeconds % 60).padStart(2, '0')} · Planned from shots {Math.floor(plannedSeconds / 60)}:{String(plannedSeconds % 60).padStart(2, '0')}</span></div><button className="lora-chip-x" aria-label="Close" disabled={busy} onClick={onClose}>×</button></div>
        <div className="sb-settings-grid">
          <label className="sb-field"><span className="mono small dim">Project type</span><select value={projectType} onChange={(event) => setProjectType(event.target.value)}><option value="film">Film</option><option value="song">Song / music video</option><option value="series">Series</option></select></label>
          <label className="sb-field"><span className="mono small dim">Total duration · minutes</span><input type="number" min="0.02" step="0.25" value={minutes} onChange={(event) => setMinutes(event.target.value)} /></label>
          {projectType === 'series' && <><label className="sb-field"><span className="mono small dim">Episodes</span><input type="number" min="1" step="1" value={episodeCount} onChange={(event) => setEpisodeCount(event.target.value)} /></label><label className="sb-field"><span className="mono small dim">Average minutes / episode</span><input type="number" min="0.02" step="0.25" value={episodeMinutes} onChange={(event) => setEpisodeMinutes(event.target.value)} placeholder="Optional" /></label></>}
          <label className="sb-field"><span className="mono small dim">Production text language</span><input list="sb-language-choices" value={productionLanguage} onChange={(event) => setProductionLanguage(event.target.value)} /><span className="small dim">Prompts, descriptions, shots, props and docs</span></label>
          <label className="sb-field"><span className="mono small dim">Dialogue language</span><input list="sb-language-choices" value={language} onChange={(event) => setLanguage(event.target.value)} /><datalist id="sb-language-choices">{LANGUAGE_CHOICES.map((item) => <option key={item} value={item} />)}</datalist><span className="small dim">Spoken dialogue and sung lyrics only</span></label>
          <label className="sb-field wide"><span className="mono small dim">Additional dialogue languages · comma separated</span><input value={additional} onChange={(event) => setAdditional(event.target.value)} placeholder="Hindi, Tamil, Spanish…" /></label>
          <label className="sb-field"><span className="mono small dim">Director's craft preset</span>
            <select value={preset} onChange={(event) => { const next = event.target.value; setPreset(next); setDirectors((d) => d.filter((id) => next && directorsOf(next).some((card) => card.id === id))) }}>
              <option value="">None</option>
              {Object.entries(DIRECTOR_PRESETS).map(([id, p]) => <option key={id} value={id}>{p.label}</option>)}
            </select>
            <span className="small dim">{preset ? DIRECTOR_PRESETS[preset].simple : 'The storytelling style the AI writer uses for your whole story — pick one to see what it means.'}</span>
          </label>
          <label className="sb-field"><span className="mono small dim">Story structure</span>
            <select value={structure} onChange={(event) => setStructure(event.target.value)}>
              <option value="">None</option>
              {Object.entries(CRAFT_STRUCTURES).map(([id, s]) => <option key={id} value={id}>{s.label}</option>)}
            </select>
            <span className="small dim">The beat-by-beat skeleton the story follows — like the steps of a dance the plot dances.</span>
          </label>
          {preset && (
            <div className="sb-field wide">
              <span className="mono small dim">Study a director's craft · pick up to {MAX_STUDY_DIRECTORS}</span>
              <span className="small dim">This teaches the AI writer the way your chosen directors actually make films — how they frame shots, write conversation and use music — and applies those moves to every scene of your story. Hover a name to see what they are known for.</span>
              <div className="sb-director-chips">
                {directorsOf(preset).map((card) => (
                  <button key={card.id} type="button" className={`sb-director-chip ${directors.includes(card.id) ? 'on' : ''}`} title={card.blurb}
                    onClick={() => setDirectors((d) => (d.includes(card.id) ? d.filter((x) => x !== card.id) : d.length < MAX_STUDY_DIRECTORS ? [...d, card.id] : d))}>
                    {card.name}
                  </button>
                ))}
              </div>
              <span className="small dim">{(directors.length ? directors.map((id) => directorsOf(preset).find((card) => card.id === id)?.blurb).filter(Boolean) : [DIRECTOR_PRESETS[preset].description]).join(' · ')}</span>
            </div>
          )}
        </div>
        <div className="sb-section-head"><span className="mono small dim">EXTERNAL-AGENT PROMPT</span><button className="btn btn-small" onClick={() => navigator.clipboard.writeText(prompt).then(() => notify('Agent prompt copied.', 'info'), () => notify('Could not copy the prompt.'))}>Copy prompt</button></div>
        <textarea className="sb-agent-prompt" rows={16} readOnly value={prompt} aria-label="External agent prompt" />
        <p className="small dim">Copy this prompt with the external-agent kit. It carries the project type, runtime, episode structure, languages and — when chosen above — the director's craft (preset grammar, structure and up to two director studies), quoted in full.</p>
        <div className="modal-foot"><button className="btn" disabled={busy} onClick={onClose}>Close</button><button className="btn btn-primary" disabled={busy || !productionLanguage.trim() || !language.trim() || !(Number(minutes) > 0)} onClick={save}>{busy ? 'Saving…' : 'Save story settings'}</button></div>
      </div>
    </div>
  )
}

function PdfDialog({ preview, done, htmlDone, busy, progress, onClose, onCompile, onCompileHtml, onOpen, onReveal, onOpenHtml, onRevealHtml }) {
  const summary = preview.summary || {}
  const waiting = summary.missing + summary.stale + summary.generating
  const pct = Math.max(0, Math.min(100, Math.round(progress?.progress || 0)))
  return (
    <div className="modal-backdrop" onPointerDown={(event) => event.target === event.currentTarget && !busy && onClose()}>
      <div className="modal sb-pdf" role="dialog" aria-modal="true" aria-label="Download preproduction review PDF">
        <div className="modal-head">
          <div><span className="mono small pink">CINEMATIC REVIEW EDITION</span><h2>{preview.title}</h2><span className="small dim">Revision {preview.revision} · Storyboard {preview.storyboardRevision} · {preview.approved ? 'Approved' : 'Review draft'}</span></div>
          <button className="lora-chip-x" aria-label="Close" disabled={busy} onClick={onClose}>×</button>
        </div>
        {preview.coverImage && <img className="sb-pdf-cover" src={fileUrl(preview.coverImage)} alt="Selected storyboard cover" />}
        <div className="sb-report-counts">
          {[['Scenes', summary.scenes], ['Shots', summary.shots], ['Beats', summary.beats], ['Beat images', summary.ready], ['Dialogue', summary.dialogue]].map(([label, value]) => <span key={label}><strong>{value || 0}</strong><span className="mono small dim">{label}</span></span>)}
        </div>
        {waiting > 0 ? <p className="notice">The complete book will still include every beat. {summary.missing > 0 && `${summary.missing} images are not generated. `}{summary.stale > 0 && `${summary.stale} images are stale. `}{summary.generating > 0 && `${summary.generating} images are still generating.`} They will have clearly labelled placeholders.</p> : <p className="notice">Every timed beat has a generated reference image. The book is ready for review.</p>}
        <div className="sb-pdf-chapters"><span>01 · Story</span><span>02 · World</span><span>03 · Character Bible</span><span>04 · Screenplay</span><span>05 · Shot Book</span><span>06 · Beat Atlas</span><span>07 · Appendix</span></div>
        <p className="small dim">Includes the complete screenplay, full character bibles and reference views, cast and locations, every shot and H3 prompt, and every timed beat with its image, timing, performance, sound, motion and storyboard prompt. Compiled locally on A4 pages.</p>
        <p className="small dim">The web edition ships the same content as a simple ready-to-host website: one zip with the whole site and every image. Unzip it anywhere, open index.html, or upload the folder to any static host and share the link. No libraries, no player — it just scrolls.</p>
        {(busy || progress) && !done && (
          <div className="sb-pdf-progress" role="status" aria-live="polite">
            <div className="sb-pdf-progress-copy small">
              <span>{progress?.detail || 'Compiling cinematic review PDF…'}</span>
              <span className="mono">{pct}%</span>
            </div>
            <div className="sb-pdf-progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
              <span className={progress?.stage === 'rendering' ? 'is-rendering' : ''} style={{ width: `${Math.max(3, pct)}%` }} />
            </div>
          </div>
        )}
        {done && <p className="notice">PDF saved: {done}</p>}
        {htmlDone && <p className="notice">Review site saved: {htmlDone} — unzip and open index.html, or host the folder anywhere.</p>}
        <div className="modal-foot">
          <button className="btn" disabled={busy} onClick={onClose}>Close</button>
          {done && <><button className="btn" onClick={onReveal}>Show in folder</button><button className="btn btn-primary" onClick={onOpen}>Open PDF</button></>}
          {htmlDone && !done && <><button className="btn" onClick={onRevealHtml}>Show the site zip</button><button className="btn btn-primary" onClick={onOpenHtml}>Open the site zip</button></>}
          {!done && !htmlDone && <><button className="btn" disabled={busy} onClick={onCompileHtml} title="The same review as a simple ready-to-host website in one zip">{busy ? 'Compiling your review…' : 'Download review website'}</button><button className="btn btn-primary" disabled={busy || !summary.scenes} onClick={onCompile}>{busy ? 'Compiling your review…' : 'Download cinematic PDF'}</button></>}
        </div>
      </div>
    </div>
  )
}

function ImportDialog({ preview, busy, onClose, onConfirm }) {
  const [mapping, setMapping] = useState(() => Object.fromEntries((preview.characters || []).map((person) => [person.externalId, person.suggestedCharacterId || null])))
  const counts = preview.summary || {}
  return (
    <div className="modal-backdrop" onPointerDown={(event) => event.target === event.currentTarget && !busy && onClose()}>
      <div className="modal sb-import" role="dialog" aria-modal="true" aria-label="Import preproduction">
        <div className="modal-head">
          <div><h2>Import preproduction</h2><span className="small dim">{counts.name} · {counts.generator}</span></div>
          <button className="lora-chip-x" aria-label="Close" disabled={busy} onClick={onClose}>×</button>
        </div>
        <div className="sb-report-counts">
          {[['Acts', counts.acts], ['Scenes', counts.scenes], ['Shots', counts.shots], ['Beats', counts.beats], ['Dialogue', counts.dialogue], ['H3 prompts', counts.prompts], ['Assets', counts.assets]].map(([label, value]) => <span key={label}><strong>{value || 0}</strong><span className="mono small dim">{label}</span></span>)}
        </div>
        {!!preview.errors?.length && <section className="sb-report-problems"><h3 className="pink">Fix before import</h3>{preview.errors.map((problem, index) => <p className="small" key={`e${index}`}><code>{problem.path}</code> {problem.message}</p>)}</section>}
        {!!preview.warnings?.length && <section className="sb-report-problems warnings"><h3>Review warnings</h3>{preview.warnings.map((problem, index) => <p className="small dim" key={`w${index}`}><code>{problem.path}</code> {problem.message}</p>)}</section>}
        {!preview.errors?.length && !preview.warnings?.length && <p className="notice">The package passed every structural and H3 prompt check.</p>}
        {!!preview.characters?.length && <section className="sb-report-cast"><h3>Character mapping</h3><p className="small dim">Choose an existing character preset, or keep each person as a made-up film character.</p>{preview.characters.map((person) => <label className="sb-report-person" key={person.externalId}><span>{person.name}<span className="mono small dim"> {person.externalId}</span></span><select value={mapping[person.externalId] || ''} onChange={(event) => setMapping((current) => ({ ...current, [person.externalId]: event.target.value || null }))}><option value="">Made-up film character</option>{person.choices.map((choice) => <option key={choice.id} value={choice.id}>{choice.name}</option>)}</select></label>)}</section>}
        <p className="small dim">Import copies the package and its media into Techlit Studio. It creates an editable film only; it does not generate images, voices or video.</p>
        <div className="modal-foot">
          <button className="btn" disabled={busy} onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy || !preview.valid} onClick={() => onConfirm(mapping)}>{busy ? 'Importing…' : preview.valid ? 'Import film' : 'Fix errors to import'}</button>
        </div>
      </div>
    </div>
  )
}

function MuseMenu({ label, what, disabled, saved, target, onLocal, onRunpod }) {
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  useEffect(() => {
    if (!open) return
    const away = (e) => !box.current?.contains(e.target) && setOpen(false)
    const key = (e) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('pointerdown', away)
    window.addEventListener('keydown', key)
    return () => (window.removeEventListener('pointerdown', away), window.removeEventListener('keydown', key))
  }, [open])
  const pick = (openIn) => {
    setOpen(false)
    openIn(target)
  }
  return (
    <div className="sb-package" ref={box}>
      <button className="btn btn-small" disabled={disabled} onClick={() => setOpen((v) => !v)} title={`Edit this ${what}'s Muse Director workflow in ComfyUI`}>
        {label} ▾{saved && <span className="sb-saved-mark" title={`This ${what} has its own saved workflow`}>saved</span>}
      </button>
      {open && (
        <div className="sb-package-popover sb-muse-popover">
          <button onClick={() => pick(onLocal)}>
            <strong>Local Muse Director</strong>
            <span>This PC · CPU-only, no GPU needed · autosaves to this {what}</span>
          </button>
          <button onClick={() => pick(onRunpod)}>
            <strong>RunPod Muse Director</strong>
            <span>Cloud GPU · autosaves to this {what} on RunPod</span>
          </button>
        </div>
      )}
    </div>
  )
}

function RebuildDirectorMenu({ disabled, busy, onRebuild }) {
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  useEffect(() => {
    if (!open) return
    const away = (e) => !box.current?.contains(e.target) && setOpen(false)
    const key = (e) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('pointerdown', away)
    window.addEventListener('keydown', key)
    return () => (window.removeEventListener('pointerdown', away), window.removeEventListener('keydown', key))
  }, [open])
  const pick = (includeShots) => {
    setOpen(false)
    onRebuild(includeShots)
  }
  return (
    <div className="sb-package" ref={box}>
      <button className="btn btn-small" disabled={disabled || busy} onClick={() => setOpen((v) => !v)} title="Regenerate Director workflows for every scene in this film from its current storyboard">
        {busy ? 'Rebuilding…' : 'Rebuild Director ▾'}
      </button>
      {open && (
        <div className="sb-package-popover sb-muse-popover">
          <button onClick={() => pick(false)}>
            <strong>Rebuild all scene workflows</strong>
            <span>Every scene with shots · cast faces, location, CUT prompts, durations &amp; LoRAs</span>
          </button>
          <button onClick={() => pick(true)}>
            <strong>Rebuild all scenes &amp; shots</strong>
            <span>Also regenerate a single-shot Director workflow for every shot</span>
          </button>
        </div>
      )}
    </div>
  )
}

export default function StoryBuilder({ notify, filmShotToCreate, go, openBlender, openMuseBrowser, openMuseLocal, info }) {
  const [films, setFilms] = useState([])
  const [filmId, setFilmId] = useState('')
  const [nightAct, setNightAct] = useState('')
  const [film, setFilm] = useState(null)
  const [board, setBoard] = useState(null)
  const [models, setModels] = useState(null)
  const [model, setModel] = useState('')
  const [sceneId, setSceneId] = useState(null)
  const [shotId, setShotId] = useState(null)
  const [beatId, setBeatId] = useState(null)
  const [busy, setBusy] = useState('')
  const [scope, setScope] = useState('scene') // what Generate covers: beat | shot | scene
  const [animaticScope, setAnimaticScope] = useState('scene') // what the animatic plays: shot | scene | act | film
  const [animaticBusy, setAnimaticBusy] = useState(false)
  const [animatic, setAnimatic] = useState(null)
  const [planBrief, setPlanBrief] = useState('')
  const [proposal, setProposal] = useState(null)
  const [packagePreview, setPackagePreview] = useState(null)
  const [packageSource, setPackageSource] = useState(null)
  const [packageBusy, setPackageBusy] = useState(false)
  const [pdfPreview, setPdfPreview] = useState(null)
  const [pdfDone, setPdfDone] = useState(null)
  const [htmlDone, setHtmlDone] = useState(null)
  const [pdfProgress, setPdfProgress] = useState(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [museSaved, setMuseSaved] = useState({ scene: false, shot: false })
  const [rebuildBusy, setRebuildBusy] = useState(false)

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
    const offPdf = PP().onPdfProgress?.((progress) => {
      if (!progress) setPdfProgress(null)
      else if (!progress.filmId || progress.filmId === filmId) setPdfProgress(progress)
    })
    const offNight = window.ivstudio.createSetups.onNight((ev) => {
      if (!ev) return
      if (ev.state === 'rendering') notify(`Overnight: rendering ${ev.done + 1} of ${ev.count} — ${ev.title}`, 'info')
      if (ev.state === 'done' || ev.state === 'cancelled') {
        const rendered = (ev.results || []).filter((r) => r.status === 'rendered').length
        const failed = (ev.results || []).filter((r) => r.status === 'error')
        notify(`Overnight ${ev.state}: ${rendered} shot${rendered === 1 ? '' : 's'} rendered${failed.length ? `, ${failed.length} failed (${failed[0].title}: ${failed[0].error})` : ''}. Takes are on each shot's storyboard.`, 'info')
        load()
      }
    })
    return () => (offProduction(), offBoard(), offPdf?.(), offNight?.())
  }, [filmId, sceneId, shotId])

  const scene = film?.scenes.find((sc) => sc.id === sceneId)
  const shot = scene?.shots.find((sh) => sh.id === shotId)
  useEffect(() => {
    let live = true
    if (!filmId || !sceneId) {
      setMuseSaved({ scene: false, shot: false })
      return
    }
    const M = window.ivstudio.muse
    Promise.all([
      M.saved(filmId, sceneId).catch(() => false),
      shotId ? M.saved(filmId, sceneId, shotId).catch(() => false) : Promise.resolve(false)
    ]).then(([sceneSaved, shotSaved]) => {
      if (live) setMuseSaved({ scene: sceneSaved, shot: shotSaved })
    })
    return () => { live = false }
  }, [filmId, sceneId, shotId, film?.revision, rebuildBusy])

  async function rebuildDirector(includeShots) {
    if (!film) return
    const scenes = (film.scenes || []).filter((sc) => (sc.shots || []).length)
    if (!scenes.length) return notify('This film has no scenes with shots yet.', 'info')
    const shotCount = scenes.reduce((n, sc) => n + sc.shots.length, 0)
    const ok = await ask({
      title: includeShots ? `Rebuild all scene and shot Director workflows in "${film.name}"?` : `Rebuild all scene Director workflows in "${film.name}"?`,
      message: includeShots
        ? `This regenerates ${scenes.length} scene workflow${scenes.length === 1 ? '' : 's'} and ${shotCount} shot workflow${shotCount === 1 ? '' : 's'} from the current storyboard (cast faces, locations, prompts, durations, LoRAs, previz and voice lines). Any manual node edits in those saved workflows are replaced.`
        : `This regenerates ${scenes.length} scene Director workflow${scenes.length === 1 ? '' : 's'} from the current storyboard (cast faces, locations, CUT prompts, durations, LoRAs, previz and voice lines). Any manual node edits in those scene workflows are replaced. Shot workflows are left alone.`,
      confirm: 'Rebuild'
    })
    if (!ok) return
    setRebuildBusy(true)
    try {
      const r = await window.ivstudio.muse.rebuildAll({ filmId, includeShots })
      const skipped = r.skipped.length ? ` (${r.skipped.length} empty scene${r.skipped.length === 1 ? '' : 's'} skipped)` : ''
      notify(`Rebuilt ${r.total} Director workflow${r.total === 1 ? '' : 's'} in "${film.name}"${skipped}. Open one in Local or RunPod ComfyUI to review it.`, 'ok')
    } catch (err) {
      notify(err.message)
    } finally {
      setRebuildBusy(false)
    }
  }
  const beats = useMemo(() => shot ? normalizeBeats(shot) : [], [shot])
  // the RunPod-cloud pick in the model picker routes beat images to MiniMax H3 Image there; uncensored mode does
  // the same inside Images whatever is picked
  const via = model === 'runpod-h3' ? 'runpod-h3' : null
  const selectedBeat = beats.find((beat) => beat.id === beatId) || beats[0]
  const selectedImage = board?.images.find((item) => item.beatId === selectedBeat?.id)
  const counts = useMemo(() => (board?.images || []).reduce((out, item) => ({ ...out, [item.status]: (out[item.status] || 0) + 1 }), {}), [board])

  async function act(fn, success = null) {
    setBusy('work')
    try { const result = await fn(); if (success) notify(success, 'info'); return result } catch (e) { notify(e.message) } finally { setBusy('') }
  }
  const operation = (op) => act(() => OPS().operate(filmId, { ...op, expectedRevision: film.revision }))
  const editShot = (patch) => operation({ type: 'update_shot', sceneId, shotId, patch })
  // Generate in the chosen scope: the selected beat regenerates even if it's ready; a shot, scene or the
  // whole film generates only what's missing, stale or failed, so finished images are never redone.
  const generate = () => act(async () => {
    await S().finalize(filmId)
    if (scope === 'beat') {
      if (!selectedBeat) throw new Error('Pick a beat first.')
      return S().generate(filmId, { model, beatIds: [selectedBeat.id], megapixels: 1, via })
    }
    const inScope = (board?.images || []).filter((i) => scope === 'film' || (scope === 'scene' ? i.sceneId === sceneId : i.shotId === shotId))
    const ids = inScope.filter((i) => ['missing', 'stale', 'error'].includes(i.status)).map((i) => i.beatId)
    if (!ids.length) throw new Error(`Nothing to generate in this ${scope} — every beat image is ready.`)
    return S().generate(filmId, { model, beatIds: ids, megapixels: 1, via })
  }, scope === 'beat' ? 'Generating this beat’s image.' : `Generating the ${scope}’s missing images.`)
  const approveFinal = () => act(() => S().approve(filmId, { final: true }), 'Storyboard approved.')
  // The storyboard played as a film: each beat image held for exactly its beat length, scoped as chosen.
  async function makeAnimatic() {
    setAnimaticBusy(true)
    try {
      const target = animaticScope === 'shot' ? { shotId } : animaticScope === 'scene' ? { sceneId } : animaticScope === 'act' ? { actId: scene?.actId } : {}
      const made = await S().animatic(filmId, target)
      setAnimatic(made)
      notify(`Animatic ready: ${made.beats} beats, ${made.seconds}s.`, 'info')
    } catch (e) {
      notify(e.message)
    } finally {
      setAnimaticBusy(false)
    }
  }
  async function exportAnimatic(file) {
    try {
      const saved = await S().saveAnimatic(file)
      if (saved) notify(`Animatic exported: ${saved}`, 'info')
    } catch (e) {
      notify(e.message)
    }
  }
  const approveImage = () => selectedBeat && act(() => S().approve(filmId, { beatId: selectedBeat.id }), 'Image approved.')
  const openInCreate = (useSelectedBeat = true) => act(async () => {
    if (useSelectedBeat && selectedBeat && selectedImage?.status === 'ready') {
      await S().useImage(filmId, selectedBeat.id)
    }
    const request = await P().createRequest(filmId, shotId)
    filmShotToCreate(request)
  })
  const directVideo = () => openInCreate(true)
  const duration = (seconds) => operation({ type: 'duration', sceneId, shotId, seconds, policy: 'keep' })
  const plan = () => act(async () => setProposal(await P().planShot(filmId, sceneId, shotId, { brief: planBrief })))
  const acceptPlan = () => {
    if (!proposal?.contract) return
    const contract = proposal.contract
    act(() => OPS().operate(filmId, { type: 'update_shot', sceneId, shotId, expectedRevision: film.revision, patch: { beats: contract.beats, intent: contract.intent, locks: contract.locks, motion_style: contract.motion_style } }), 'AI plan applied as a new revision.')
    setProposal(null)
  }
  async function inspectPackage(directory) {
    setPackageBusy(true)
    try {
      const source = await PP().pick(directory)
      if (!source) return
      const preview = await PP().inspect(source)
      setPackageSource(source)
      setPackagePreview(preview)
    } catch (error) {
      notify(error.message)
    } finally {
      setPackageBusy(false)
    }
  }
  async function importPackage(characters) {
    setPackageBusy(true)
    try {
      const imported = await PP().import(packageSource, { fingerprint: packagePreview.fingerprint, characters })
      setPackagePreview(null)
      setPackageSource(null)
      setFilms(await P().list())
      setFilmId(imported.id)
      notify(`Imported ${imported.name}: ${imported.scenes.length} scenes, ready to edit.`, 'info')
    } catch (error) {
      if (error.report) setPackagePreview(error.report)
      notify(error.message)
    } finally {
      setPackageBusy(false)
    }
  }
  async function exportPackage() {
    setPackageBusy(true)
    try {
      const file = await PP().export(filmId)
      if (file) notify(`Preproduction package saved: ${file}`, 'info')
    } catch (error) {
      notify(error.message)
    } finally {
      setPackageBusy(false)
    }
  }
  async function downloadAgentKit() {
    setPackageBusy(true)
    try {
      const file = await PP().agentKit()
      if (file) notify(`External-agent kit saved: ${file}`, 'info')
    } catch (error) {
      notify(error.message)
    } finally {
      setPackageBusy(false)
    }
  }
  async function saveStorySettings(settings) {
    const saved = await act(() => P().update(filmId, settings), 'Story settings saved.')
    if (saved) setSettingsOpen(false)
  }
  async function reviewPdf() {
    setPackageBusy(true)
    try {
      setPdfDone(null)
      setPdfPreview(await PP().review(filmId))
    } catch (error) {
      notify(error.message)
    } finally {
      setPackageBusy(false)
    }
  }
  // Opens Render queue in Approved overnight mode for this film and act: every approved Create setup
  // (plus saved scene Director workflows) renders in turn, with live progress and GPU auto-shutdown.
  function overnight() {
    if (!film) return
    window.dispatchEvent(new CustomEvent('iv:go', { detail: { page: 'queue', section: 'video', queueMode: 'approved', queueFilmId: `project:${filmId}`, queueActId: nightAct || null } }))
  }
  async function compilePdf() {
    setPackageBusy(true)
    setPdfProgress({ stage: 'preparing', detail: 'Preparing review data…', progress: 2 })
    try {
      const result = await PP().pdf(filmId)
      if (result?.file) {
        setPdfDone(result.file)
        notify(`Cinematic review PDF saved: ${result.file}`, 'info')
      }
    } catch (error) {
      notify(error.message)
    } finally {
      setPackageBusy(false)
      setPdfProgress(null)
    }
  }
  // The same review document as the PDF, as a simple ready-to-host website in one zip.
  async function compileHtml() {
    setPackageBusy(true)
    setPdfProgress({ stage: 'preparing', detail: 'Preparing review data…', progress: 2 })
    try {
      const result = await PP().html(filmId)
      if (result?.file) {
        setHtmlDone(result.file)
        notify(`Review site saved (${result.cards} shot and beat cards): ${result.file}`, 'info')
      }
    } catch (error) {
      notify(error.message)
    } finally {
      setPackageBusy(false)
      setPdfProgress(null)
    }
  }

  return (
    <div className="sb-page">
      <header className="sb-toolbar">
        <div className="sb-toolbar-row">
          <div className="sb-toolbar-title"><span className="mono small">STORY BUILDER</span><h2>{film?.name || 'Choose a film'}</h2></div>
          <span className="sb-spacer" />
          <div className="sb-toolbar-actions">
            <details className="sb-package">
              <summary className={`btn btn-small ${packageBusy ? 'busy' : ''}`}>{packageBusy ? 'Working…' : 'Preproduction'}</summary>
              <div className="sb-package-popover">
                <button disabled={packageBusy} onClick={() => inspectPackage(false)}>Import JSON / ZIP</button>
                <button disabled={packageBusy} onClick={() => inspectPackage(true)}>Import folder</button>
                <button disabled={!film || packageBusy} onClick={() => setSettingsOpen(true)}>Story settings & agent prompt</button>
                <button disabled={!film || packageBusy} onClick={exportPackage}>Export current film</button>
                <button disabled={packageBusy} onClick={downloadAgentKit}>Download external-agent kit</button>
                <button disabled={!film || packageBusy || board?.running || film?.writing} onClick={reviewPdf}>Download cinematic review PDF</button>
              </div>
            </details>
            <MuseMenu label="Edit Shot in ComfyUI" what="shot" disabled={!shot} saved={museSaved.shot} target={{ filmId, sceneId, shotId }} onLocal={openMuseLocal} onRunpod={openMuseBrowser} />
            <MuseMenu label="Edit Scene in ComfyUI" what="scene" disabled={!scene} saved={museSaved.scene} target={{ filmId, sceneId }} onLocal={openMuseLocal} onRunpod={openMuseBrowser} />
            <RebuildDirectorMenu disabled={!film || !film.scenes?.length} busy={rebuildBusy} onRebuild={rebuildDirector} />
            <button className="btn btn-small" disabled={!shot || !selectedBeat || selectedImage?.status !== 'ready' || !!busy} onClick={directVideo} title="Attach the selected beat image as the opening frame and open Create">Use image & generate video</button>
            <button className="btn btn-small btn-primary" disabled={!shot || !!busy} onClick={() => openInCreate(true)} title="Open Create with all references (characters, environments, props, beat images, video, audio), beats, and detailed Ref2VA body-movement prompt">Open in Create</button>
            <button className="btn btn-small" disabled={!film} onClick={() => openBlender({ filmId, sceneId })}>Export to Blender</button>
            {film?.acts?.length > 1 && (
              <select className="sb-night-act" value={nightAct} onChange={(e) => setNightAct(e.target.value)} disabled={!film || film?.writing} title="Which act to render overnight" aria-label="Overnight act">
                <option value="">All acts</option>
                {film.acts.map((a, i) => <option key={a.id} value={a.id}>{a.title || `Act ${i + 1}`}</option>)}
              </select>
            )}
            <button className="btn btn-small" disabled={!film || film?.writing} onClick={overnight} title="Pick an act and render every approved shot setup and saved scene workflow, one at a time, unattended. Approve setups in Create first.">Overnight</button>
          </div>
        </div>
        {film && (
          <div className="sb-toolbar-row sb-toolbar-nav">
            <label className="sb-pick"><span className="mono">Film</span><select value={filmId} onChange={(e) => setFilmId(e.target.value)}>{films.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
            <label className="sb-pick"><span className="mono">Scene</span>
              <select value={sceneId || ''} onChange={(e) => {
                const next = film.scenes.find((sc) => sc.id === e.target.value)
                setSceneId(next?.id || null)
                setShotId(next?.shots[0]?.id || null)
              }}>
                {film.scenes.map((sc, i) => <option key={sc.id} value={sc.id}>{i + 1}. {(sc.heading || sc.location || sc.id).slice(0, 42)}</option>)}
              </select>
            </label>
            <label className="sb-pick"><span className="mono">Shot</span>
              <select value={shotId || ''} onChange={(e) => setShotId(e.target.value)}>
                {(scene?.shots || []).map((sh, i) => <option key={sh.id} value={sh.id}>Shot {i + 1} · {(sh.action || sh.id).slice(0, 38)}</option>)}
              </select>
            </label>
            <button className="btn btn-small" title="Add a scene" onClick={() => act(() => P().editScene(filmId, sceneId || film.scenes.at(-1)?.id || null, { add: true }), 'Scene added.')}>+ Scene</button>
            <button className="btn btn-small" disabled={!scene} title="Add a shot to this scene" onClick={() => scene && act(() => P().editShot(filmId, scene.id, scene.shots.at(-1)?.id || null, { add: true, action: '', seconds: 5 }), 'Shot added.')}>+ Shot</button>
          </div>
        )}
      </header>
      {!film && <p className="dim">Create a project first, then open it here.</p>}
      {film && (
        <>
          <div className="sb-grid">
            <main className="sb-editor">
              {scene && <section className="sb-scene-banner">
                <div className="sb-scene-kicker mono small">SCENE {film.scenes.indexOf(scene) + 1}<span className="dim"> · {scene.stale ? 'changed since planning' : 'current revision'}</span></div>
                <Cell value={scene.heading} onCommit={(value) => act(() => P().editScene(filmId, sceneId, { heading: value }))} />
              </section>}
              {shot && <>
                <section className="sb-shot-fields">
                  <label className="sb-field wide sb-hero"><span className="mono small dim">Action</span><Cell area value={shot.action} onCommit={(value) => editShot({ action: value })} /></label>
                  <div className="sb-field-row">
                    <label className="sb-field"><span className="mono small dim">Camera</span><Cell value={shot.camera || ''} onCommit={(value) => editShot({ camera: value })} /></label>
                    <label className="sb-field sb-num"><span className="mono small dim">Seconds</span><Cell type="number" value={shot.seconds} onCommit={duration} /></label>
                    <label className="sb-field"><span className="mono small dim">Speaker</span><Cell value={shot.speaker || ''} onCommit={(value) => editShot({ speaker: value })} /></label>
                  </div>
                  <label className="sb-field wide"><span className="mono small dim">Ends with / handoff</span><Cell area value={shot.ends || ''} onCommit={(value) => editShot({ ends: value })} /></label>
                  <label className="sb-field wide"><span className="mono small dim">Exact dialogue</span><Cell area value={shot.line || ''} onCommit={(value) => editShot({ line: value })} /></label>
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
              </>}
              {scene && (
                <section className="sb-all-beats">
                  <div className="sb-section-head"><span className="mono small dim">ALL BEATS · {scene.heading || sceneId}</span><span className="small dim">{scene.shots.reduce((total, sh) => total + normalizeBeats(sh).length, 0)} beats in {scene.shots.length} shot{scene.shots.length === 1 ? '' : 's'}</span></div>
                  {scene.shots.map((sh, i) => {
                    const shBeats = normalizeBeats(sh)
                    const current = sh.id === shotId
                    return (
                      <div className={`sb-shot-beats ${current ? 'on' : ''}`} key={sh.id}>
                        <div className="sb-shot-beats-head">
                          <button className="sb-shot-beats-open" onClick={() => setShotId(sh.id)} title={current ? 'The shot open above' : 'Open this shot’s fields above'}>
                            <span className="mono small dim">SHOT {i + 1}</span>
                            <span className="small sb-shot-beats-action">{sh.action || sh.id}</span>
                            <span className="mono small dim">{sh.seconds}s · 24 fps · {shBeats.length}/5</span>
                          </button>
                          <button className="btn btn-small" disabled={shBeats.length >= 5} onClick={() => operation({ type: 'add_beat', sceneId, shotId: sh.id })}>+ Beat</button>
                        </div>
                        <BeatEditor film={film} shot={sh} sceneId={sceneId} beats={shBeats} selectedBeatId={current ? selectedBeat?.id : null} onSelect={(bid) => { setShotId(sh.id); setBeatId(bid) }} onOperation={operation} />
                      </div>
                    )
                  })}
                </section>
              )}
              {!shot && <p className="dim">Add a shot to start directing this scene.</p>}
            </main>
            <aside className="sb-inspector">
              <div className="sb-section-head"><span className="mono small dim">STORYBOARD</span><span className={`sb-pill ${board?.approved ? 'approved' : ''}`}>{board?.approved ? 'Approved' : 'Draft'}</span></div>
              <ModelPicker models={models} value={model} onChange={setModel} uncensored={!!info?.uncensored} />
              <div className="sb-generation-actions">
                <select className="sb-scope" value={scope} onChange={(e) => setScope(e.target.value)} title="What Generate covers" aria-label="Generation scope">
                  <option value="beat">This beat</option>
                  <option value="shot">This shot</option>
                  <option value="scene">This scene</option>
                </select>
                <button className="btn btn-small btn-primary" disabled={!model || board?.running || !!busy || (scope === 'beat' && !selectedBeat)} onClick={generate}>{board?.running ? 'Generating…' : 'Generate'}</button>
                {board?.running && <button className="btn btn-small" onClick={() => act(() => S().cancel(filmId), 'Generation cancelled.')}>Cancel</button>}
                <button className="btn btn-small" disabled={!board?.images.some((i) => i.status === 'ready') || !!busy} onClick={approveFinal}>Approve storyboard</button>
              </div>
              <div className="sb-counts">
                {Object.entries(counts).map(([key, value]) => <span key={key} className={`sb-pill ${key}`}>{key} {value}</span>)}
                {!Object.keys(counts).length && <span className="small dim">No images yet</span>}
              </div>
              <div className="sb-animatic">
                <div className="sb-section-head"><span className="mono small dim">ANIMATIC</span><span className="small dim">time-matched beat images</span></div>
                <div className="sb-generation-actions">
                  <select className="sb-scope" value={animaticScope} onChange={(e) => setAnimaticScope(e.target.value)} aria-label="Animatic scope" title="What the animatic plays">
                    <option value="shot">This shot</option>
                    <option value="scene">This scene</option>
                    <option value="act">This act</option>
                    <option value="film">Whole film</option>
                  </select>
                  <button className="btn btn-small" disabled={animaticBusy || board?.running || !board?.images.length} onClick={makeAnimatic}>{animaticBusy ? 'Building…' : 'Preview animatic'}</button>
                </div>
                {(animatic || board?.animatic) && (
                  <>
                    <video key={(animatic || board.animatic).at} className="sb-animatic-video" controls src={fileUrl((animatic || board.animatic).file)} />
                    <div className="sb-animatic-foot">
                      <span className="small dim">{(animatic || board.animatic).seconds}s · {(animatic || board.animatic).beats} beats · {(animatic || board.animatic).images} with images · {(animatic || board.animatic).scope}</span>
                      <button className="btn btn-small" onClick={() => exportAnimatic((animatic || board.animatic).file)}>Export MP4…</button>
                    </div>
                  </>
                )}
              </div>
              {selectedBeat && <div className="sb-selected-beat">
                <span className="mono small dim">SELECTED BEAT · {selectedBeat.fromFrame / 24}–{selectedBeat.toFrame / 24}s</span>
                {selectedImage?.file && selectedImage.status === 'ready' ? (
                  <div className="sb-frame">
                    <img className="sb-image" src={fileUrl(selectedImage.file)} alt={selectedImage.action} />
                    <span className={`sb-pill ${selectedImage.approved ? 'approved' : 'ready'}`}>{selectedImage.approved ? 'Approved' : 'Ready'}</span>
                  </div>
                ) : <div className="sb-image-empty">{selectedImage?.status || 'missing'}<span className="small dim">Generate this beat's reference image</span></div>}
                {selectedImage?.error && <p className="small pink">{selectedImage.error}</p>}
                {selectedImage?.stale && <p className="small pink">This image is from before the beat changed. Regenerate it before approval.</p>}
                <p className="small sb-prompt">{selectedImage?.prompt}</p>
                <div className="media-actions">
                  <button className="btn btn-small" disabled={selectedImage?.status !== 'ready' || !!busy} onClick={approveImage}>{selectedImage?.approved ? 'Approved' : 'Approve image'}</button>
                  <button className="btn btn-small" disabled={!model || board?.running || !!busy} onClick={() => act(() => S().generate(filmId, { model, beatIds: [selectedBeat.id], megapixels: 1, via }), 'Regenerating this beat.')}>Regenerate beat</button>
                </div>
                <p className="small dim">{selectedImage?.model ? `Model: ${selectedImage.model}` : 'The selected model is recorded on every image.'}</p>
              </div>}
            </aside>
          </div>
          <footer className="sb-statusbar"><span>{shot ? `${scene?.heading || sceneId} · Shot ${(scene?.shots || []).indexOf(shot) + 1}${selectedBeat ? ` · Beat ${beats.findIndex((b) => b.id === selectedBeat.id) + 1}` : ''}` : 'No shot selected'}</span><span>{board?.running ? 'Storyboard worker running' : busy ? 'Saving…' : 'All changes saved through the production service'}</span></footer>
        </>
      )}
      {settingsOpen && film && <StorySettingsDialog film={film} busy={busy || packageBusy} onClose={() => setSettingsOpen(false)} onSave={saveStorySettings} notify={notify} />}
      {pdfPreview && <PdfDialog preview={pdfPreview} done={pdfDone} htmlDone={htmlDone} busy={packageBusy} progress={pdfProgress} onClose={() => !packageBusy && setPdfPreview(null)} onCompile={compilePdf} onCompileHtml={compileHtml} onOpen={() => window.ivstudio.files.open(pdfDone).catch((error) => notify(error.message))} onReveal={() => window.ivstudio.files.reveal(pdfDone).catch((error) => notify(error.message))} onOpenHtml={() => window.ivstudio.files.open(htmlDone).catch((error) => notify(error.message))} onRevealHtml={() => window.ivstudio.files.reveal(htmlDone).catch((error) => notify(error.message))} />}
      {packagePreview && <ImportDialog preview={packagePreview} busy={packageBusy} onClose={() => !packageBusy && setPackagePreview(null)} onConfirm={importPackage} />}
    </div>
  )
}
