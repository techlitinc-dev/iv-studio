import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fileUrl } from './edit/model'
import { LoraPicker, LoraThumb, loraTitle, useYours } from './Loras'
import { DropIcon, StepHead } from './CreateKit'
import { CinemaChips, CinemaPicker } from './CraftKit'
import { PromptDiff } from './Compare'
import { ask } from './Confirm'
import { PICTURE_ROLES } from '../../../service/lookbrief'
import { withSetups, withoutSetups } from '../../../service/setuptext'

const P = () => window.ivstudio.productions
const L = () => window.ivstudio.lookdev

const base = (file) => String(file || '').split(/[\\/]/).pop()
const shortName = (model) => String(model).split(/[\\/]/).pop().replace(/\.(safetensors|gguf)$/i, '')
const STATUS_LABEL = { empty: 'not started', generating: 'generating', ready: 'ready', stale: 'stale', error: 'error' }
const statusLabel = (status) => STATUS_LABEL[status] || status

function StepChips({ steps }) {
  return (
    <span className="ld-steps">
      {steps.map((step) => (
        <span key={step.id} className={`ld-chip ${step.done ? 'done' : ''}`} title={`${step.label}: ${step.done ? 'done' : 'not yet'}`}>
          {step.label}
        </span>
      ))}
    </span>
  )
}

// Act → Scene → Shot → Beat: jump straight to any beat of a big film. The scene list is grouped by act.
function FilterBar({ acts, beatId, onSelect }) {
  let cur = null
  for (const act of acts) for (const scene of act.scenes) for (const shot of scene.shots) {
    if (shot.beats.some((b) => b.beatId === beatId)) cur = { act, scene, shot }
  }
  if (!cur) return null
  const firstBeatOf = (shot) => shot.beats[0]?.beatId || null
  const firstOfScene = (scene) => scene.shots.map(firstBeatOf).find(Boolean) || null
  const firstOfAct = (act) => act.scenes.map(firstOfScene).find(Boolean) || null
  const sceneOf = (id) => {
    for (const act of acts) {
      const scene = act.scenes.find((sc) => sc.sceneId === id)
      if (scene) return scene
    }
    return null
  }
  return (
    <div className="ld-filter">
      <label className="sb-field">
        <span className="mono small dim">Act</span>
        <select value={cur.act.id} onChange={(e) => { const next = firstOfAct(acts.find((a) => a.id === e.target.value) || acts[0]); if (next) onSelect(next) }}>
          {acts.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}
        </select>
      </label>
      <label className="sb-field">
        <span className="mono small dim">Scene</span>
        <select value={cur.scene.sceneId} onChange={(e) => { const next = firstOfScene(sceneOf(e.target.value)); if (next) onSelect(next) }}>
          {acts.map((a) => (
            <optgroup key={a.id} label={a.title}>
              {a.scenes.map((sc) => <option key={sc.sceneId} value={sc.sceneId}>{sc.heading}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      <label className="sb-field">
        <span className="mono small dim">Shot</span>
        <select value={cur.shot.shotId} onChange={(e) => { const next = firstBeatOf(cur.scene.shots.find((s) => s.shotId === e.target.value)); if (next) onSelect(next) }}>
          {cur.scene.shots.map((s, i) => <option key={s.shotId} value={s.shotId}>Shot {i + 1} · {s.action?.slice(0, 40) || s.shotId}</option>)}
        </select>
      </label>
      <label className="sb-field">
        <span className="mono small dim">Beat</span>
        <select value={beatId} onChange={(e) => onSelect(e.target.value)}>
          {cur.shot.beats.map((b, i) => <option key={b.beatId} value={b.beatId}>Beat {i + 1} · {b.from}–{b.to}s · {statusLabel(b.status)}</option>)}
        </select>
      </label>
    </div>
  )
}

// The progress dashboard: the whole film at a glance, filtered by movie and act. Every beat is a cell you
// can click to open it; every scene shows its stage counts; the cards total lookdev, video and upscales.
const VIDEO_LABEL = { draft: 'not filmed', ready: 'ready to film', queued: 'queued', speaking: 'voicing', rendering: 'rendering', pick: 'takes to pick', finishing: 'upscaling', finished: 'upscaled', error: 'error' }
const videoDone = (v) => ['pick', 'finishing', 'finished'].includes(v)
const upDone = (v) => v === 'finished'
const beatCounts = (beats) => ({
  total: beats.length,
  frame: beats.filter((b) => b.source).length,
  generated: beats.filter((b) => b.history.length && !b.stale).length,
  approved: beats.filter((b) => b.approved != null && !b.stale).length,
  sent: beats.filter((b) => b.sentAt && !b.stale).length
})
const cellState = (b) => (b.sentAt && !b.stale ? 'sent' : b.approved != null && !b.stale ? 'approved' : b.status)
const CELL_LABEL = { sent: 'sent to video', approved: 'approved', ready: 'generated', generating: 'generating', stale: 'stale', error: 'error', empty: 'not started' }
const shotNeedsWork = (shot) => {
  const c = beatCounts(shot.beats)
  return c.sent < c.total || !videoDone(shot.video) || !upDone(shot.video)
}

function ProgressBar({ done, total }) {
  const pct = total ? Math.round((done / total) * 100) : 0
  return (
    <span className="ld-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
      <span style={{ width: `${pct}%` }} />
    </span>
  )
}

function StatCard({ label, done, total, onClick, active }) {
  const pct = total ? Math.round((done / total) * 100) : 0
  return (
    <button className={`ld-prog-total ld-stat ${active ? 'on' : ''}`} onClick={onClick} title={onClick ? 'Click to filter to what is left' : undefined}>
      <span className="mono small dim">{label}</span>
      <strong>{done}<span className="dim">/{total}</span> <span className="ld-stat-pct mono small">{pct}%</span></strong>
      <ProgressBar done={done} total={total} />
    </button>
  )
}

function ProgressView({ films, filmId, onFilm, acts, onOpenBeat, onBriefScene, onSendKeyframes, busy }) {
  const [actId, setActId] = useState('all')
  const [needsWork, setNeedsWork] = useState(false)
  const [stage, setStage] = useState(null) // a summary card picked: show only shots lagging at that stage
  const shownActs = acts.filter((a) => actId === 'all' || a.id === actId)
  const allShots = acts.flatMap((a) => a.scenes.flatMap((sc) => sc.shots))
  const totals = beatCounts(allShots.flatMap((s) => s.beats))
  const stages = [
    ['frames', 'Beat frames', totals.frame, totals.total, (s) => beatCounts(s.beats).frame < s.beats.length],
    ['looks', 'Looks generated', totals.generated, totals.total, (s) => beatCounts(s.beats).generated < s.beats.length],
    ['approved', 'Approved', totals.approved, totals.total, (s) => beatCounts(s.beats).approved < s.beats.length],
    ['sent', 'Sent to video', totals.sent, totals.total, (s) => beatCounts(s.beats).sent < s.beats.length],
    ['video', 'Video takes', allShots.filter((s) => videoDone(s.video)).length, allShots.length, (s) => !videoDone(s.video)],
    ['upscale', 'Upscaled', allShots.filter((s) => upDone(s.video)).length, allShots.length, (s) => !upDone(s.video)]
  ]
  const lagging = stage ? stages.find(([id]) => id === stage)?.[4] : null
  const shotShown = (shot) => (!needsWork || shotNeedsWork(shot)) && (!lagging || lagging(shot))
  return (
    <main className="ld-editor ld-progress">
      <div className="ld-dash-filter">
        <label className="sb-field">
          <span className="mono small dim">Movie</span>
          <select value={filmId} onChange={(e) => onFilm(e.target.value)}>
            {films.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>
        <label className="sb-field">
          <span className="mono small dim">Act</span>
          <select value={actId} onChange={(e) => setActId(e.target.value)}>
            <option value="all">All acts</option>
            {acts.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}
          </select>
        </label>
        <label className={`ld-toggle ${needsWork ? 'on' : ''}`}>
          <input type="checkbox" checked={needsWork} onChange={(e) => setNeedsWork(e.target.checked)} />
          Only shots that need work
        </label>
        {stage && <button className="btn btn-small" onClick={() => setStage(null)}>Clear stage filter</button>}
      </div>

      <section className="ld-prog-summary">
        {stages.map(([id, label, done, total]) => (
          <StatCard key={id} label={label} done={done} total={total} active={stage === id} onClick={() => setStage(stage === id ? null : id)} />
        ))}
      </section>

      <div className="ld-legend small dim">
        {['empty', 'generating', 'ready', 'approved', 'sent', 'stale'].map((s) => (
          <span key={s}><i className={`ld-cell ld-cell-${s}`} /> {CELL_LABEL[s]}</span>
        ))}
      </div>

      {shownActs.map((act) => (
        <section key={act.id} className="ld-prog-act">
          <div className="sb-section-head"><span className="mono small dim">{act.title}</span></div>
          {act.scenes.map((scene) => {
            const beats = scene.shots.flatMap((s) => s.beats)
            const counts = beatCounts(beats)
            const shots = scene.shots.filter(shotShown)
            if (!shots.length && (needsWork || stage)) return null
            return (
              <div className="ld-prog-scene" key={scene.sceneId}>
                <div className="ld-prog-scene-head">
                  <span className="small">{scene.heading}</span>
                  <ProgressBar done={counts.sent} total={counts.total} />
                  <span className="mono small dim">frames {counts.frame}/{counts.total} · looks {counts.generated}/{counts.total} · approved {counts.approved}/{counts.total} · sent {counts.sent}/{counts.total}</span>
                  <button className="link-btn mono small" disabled={!!busy || !beats.some((b) => b.source)} title="Have the prompt writer look at each beat's guide frame and references in this scene and write its look prompt" onClick={() => onBriefScene(scene)}>
                    Brief scene with writer
                  </button>
                </div>
                {shots.map((shot, i) => (
                  <div className="ld-prog-shot" key={shot.shotId}>
                    <span className="small ld-prog-shot-name" title={shot.action}>Shot {i + 1} · {shot.action || shot.shotId}</span>
                    <span className="ld-cells">
                      {shot.beats.map((b, j) => (
                        <button
                          key={b.beatId}
                          className={`ld-cell ld-cell-${cellState(b)}`}
                          title={`Beat ${j + 1} · ${b.from}–${b.to}s · ${CELL_LABEL[cellState(b)] || b.status} — open it`}
                          onClick={() => onOpenBeat(b.beatId)}
                        />
                      ))}
                    </span>
                    <StepChips steps={shot.steps} />
                    <span className={`ld-status ${videoDone(shot.video) ? 'ld-ready' : shot.video === 'error' ? 'ld-error' : shot.video === 'rendering' || shot.video === 'finishing' ? 'ld-generating' : ''}`}>{VIDEO_LABEL[shot.video] || shot.video}</span>
                    <span className={`ld-status ${upDone(shot.video) ? 'ld-ready' : ''}`}>upscale {upDone(shot.video) ? 'done' : '—'}</span>
                    {shot.beats.filter((b) => b.approvedFile && !b.stale).length >= 2 && (
                      <button className="link-btn mono small" disabled={!!busy} title="Send this shot's approved LookDev frames (2–6) to Create as one-take keyframes in beat order" onClick={() => onSendKeyframes(shot)}>
                        Send frames → Create
                      </button>
                    )}
                    <button className="link-btn mono small" disabled={!shot.beats.length} onClick={() => onOpenBeat(shot.beats[0].beatId)}>Open</button>
                  </div>
                ))}
              </div>
            )
          })}
        </section>
      ))}
      {!shownActs.some((a) => a.scenes.some((sc) => sc.shots.some(shotShown))) && <p className="dim">Nothing matches the filters — every shot here is done, or pick another act.</p>}
    </main>
  )
}

// A generated picture large, in the same window: wheel zooms (around the pointer), drag pans, double-click
// toggles fit and 100%. ← → move through the beat's history, Esc closes. Approve and send from here.
function ZoomViewer({ beat, index, onIndex, onClose, act, filmId, off, onSend }) {
  const item = beat.history[index]
  const stage = useRef(null)
  const [view, setView] = useState({ scale: 0, x: 0, y: 0 }) // scale 0 = not measured yet
  const drag = useRef(null)
  const fit = useCallback(() => {
    const el = stage.current
    const img = el?.querySelector('img')
    if (!el || !img?.naturalWidth) return
    const scale = Math.min(el.clientWidth / img.naturalWidth, el.clientHeight / img.naturalHeight, 1)
    setView({ scale, x: (el.clientWidth - img.naturalWidth * scale) / 2, y: (el.clientHeight - img.naturalHeight * scale) / 2 })
  }, [])
  useEffect(() => {
    setView({ scale: 0, x: 0, y: 0 })
    const el = stage.current?.querySelector('img')
    if (el?.complete) fit()
  }, [index, fit])
  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight') onIndex((index + 1) % beat.history.length)
      if (e.key === 'ArrowLeft') onIndex((index + beat.history.length - 1) % beat.history.length)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [index, beat.history.length, onIndex, onClose])
  // wheel zoom needs a non-passive listener to stop the page scrolling
  useEffect(() => {
    const el = stage.current
    if (!el) return
    const wheel = (e) => {
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      const cx = e.clientX - rect.left
      const cy = e.clientY - rect.top
      setView((v) => {
        const scale = Math.min(8, Math.max(0.05, v.scale * Math.pow(1.0015, -e.deltaY)))
        const k = scale / (v.scale || scale)
        return { scale, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k }
      })
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])
  const zoomBy = (factor) => {
    const el = stage.current
    if (!el) return
    const cx = el.clientWidth / 2
    const cy = el.clientHeight / 2
    setView((v) => {
      const scale = Math.min(8, Math.max(0.05, v.scale * factor))
      const k = scale / (v.scale || scale)
      return { scale, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k }
    })
  }
  const actual = () => {
    const el = stage.current
    if (!el) return
    setView({ scale: 1, x: (el.clientWidth - (el.querySelector('img')?.naturalWidth || 0)) / 2, y: (el.clientHeight - (el.querySelector('img')?.naturalHeight || 0)) / 2 })
  }
  if (!item) return null
  return (
    <div className="ld-viewer" role="dialog" aria-label="Picture viewer">
      <div className="ld-viewer-top">
        <span className="mono small dim">
          {index + 1} of {beat.history.length}
          {item.seed != null ? ` · seed ${item.seed}` : ''}
          {item.megapixels ? ` · ${item.megapixels} MP` : ''}
          {beat.approved === index ? ' · approved' : ''}
          {!item.current ? ' · stale' : ''}
        </span>
        <span className="ld-viewer-zoom mono small">
          <button className="btn btn-small" onClick={() => zoomBy(1 / 1.25)} title="Zoom out">−</button>
          <span>{view.scale ? `${Math.round(view.scale * 100)}%` : '…'}</span>
          <button className="btn btn-small" onClick={() => zoomBy(1.25)} title="Zoom in">+</button>
          <button className="btn btn-small" onClick={fit}>Fit</button>
          <button className="btn btn-small" onClick={actual}>100%</button>
        </span>
        <button className="lora-chip-x" aria-label="Close" onClick={onClose}>×</button>
      </div>
      <div
        className={`ld-viewer-stage ${drag.current ? 'grabbing' : ''}`}
        ref={stage}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { x: e.clientX, y: e.clientY }
        }}
        onPointerMove={(e) => {
          if (!drag.current) return
          const dx = e.clientX - drag.current.x
          const dy = e.clientY - drag.current.y
          drag.current = { x: e.clientX, y: e.clientY }
          setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }))
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onDoubleClick={() => (view.scale === 1 ? fit() : actual())}
      >
        <img
          src={fileUrl(item.file)}
          alt={`Generation ${index + 1}`}
          draggable={false}
          onLoad={fit}
          style={view.scale ? { transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` } : { visibility: 'hidden' }}
        />
      </div>
      <div className="ld-viewer-bar">
        <span className="small dim ld-viewer-prompt" title={item.prompt}>{item.prompt}</span>
        <span className="ld-row">
          {beat.history.length > 1 && (
            <>
              <button className="btn btn-small" onClick={() => onIndex((index + beat.history.length - 1) % beat.history.length)}>←</button>
              <button className="btn btn-small" onClick={() => onIndex((index + 1) % beat.history.length)}>→</button>
            </>
          )}
          <button className="btn btn-small" disabled={off || !item.current || beat.approved === index} onClick={() => act(() => L().approve(filmId, beat.beatId, index), 'Image approved.')}>
            {beat.approved === index ? 'Approved' : 'Approve'}
          </button>
          <button className="btn btn-small" disabled={off || beat.refs.includes(item.file)} onClick={() => act(() => L().addRef(filmId, beat.beatId, item.file), 'Added as a reference for the next run.')}>+ ref</button>
          <button className="btn btn-small btn-primary" disabled={off || beat.approved == null || beat.stale} onClick={onSend}>{beat.external ? 'Use as first frame' : 'Send to video'}</button>
          <button className="btn btn-small" onClick={() => window.ivstudio.files.reveal(item.file).catch(() => {})}>Show file</button>
        </span>
      </div>
    </div>
  )
}

// The beat/item form, in Create → Image's own steps and pieces: in Edit mode the guide frame is <Picture 1>
// (extra references follow); in Generate mode all pictures are references. Any ready image family can run it.
function BeatEditor({ filmId, beat, status, running, busy, act, notify, go, onSend, onSendRef }) {
  const [promptDraft, setPromptDraft] = useState(null)
  const [picking, setPicking] = useState(false)
  const [cinemaOpen, setCinemaOpen] = useState(false)
  const [picked, setPicked] = useState(beat.approved ?? Math.max(0, beat.history.length - 1))
  const [refining, setRefining] = useState(false)
  const [noteDraft, setNoteDraft] = useState(null)
  const [proposal, setProposal] = useState(null)
  const [variants, setVariants] = useState(null)
  const [zoomed, setZoomed] = useState(false)
  const [more, setMore] = useState(false)
  const [writerEngine, setWriterEngine] = useState('local')
  const [yours, , reloadYours] = useYours()
  useEffect(() => {
    window.ivstudio.prompts.status().then((s) => setWriterEngine(s?.engine || 'local'), () => {})
  }, [])
  const writerLabel = { hermes: 'Hermes', claude: 'Claude', codex: 'ChatGPT' }[writerEngine] || 'writer'
  useEffect(() => {
    setPromptDraft(null)
    setNoteDraft(null)
    setProposal(null)
    setVariants(null)
    setPicked(beat.approved ?? Math.max(0, beat.history.length - 1))
    setZoomed(false)
  }, [beat.beatId])
  useEffect(() => setPicked(beat.approved ?? Math.max(0, beat.history.length - 1)), [beat.history.length, beat.approved])

  const prompt = promptDraft ?? beat.prompt
  const item = beat.history[picked] || null
  const off = !!busy || running
  const save = (patch) => act(() => L().updateBeat(filmId, beat.beatId, patch))
  const loraInfo = (name) => yours?.find((x) => x.name === name)
  const pictures = [beat.source, ...beat.refs].filter(Boolean)

  function addLora({ name, words = [], title }) {
    if (beat.loras.some((l) => l.name === name)) return notify(`${title || loraTitle(name)} is already on.`, 'info')
    const info = loraInfo(name)
    const add = info?.prefs?.autoTrigger !== false ? words.filter((w) => w && !prompt.includes(w)) : []
    save({ loras: [...beat.loras, { name, strength: info?.prefs?.strength ?? 1 }], ...(add.length ? { prompt: `${add.join(', ')}. ${prompt}` } : {}) })
    if (add.length) notify(`Added ${title || loraTitle(name)} and its trigger words (${add.join(', ')}).`, 'info')
    setPicking(false)
    reloadYours()
  }
  async function addRefs(paths) {
    for (const file of (paths || []).filter(Boolean)) await act(() => L().addRef(filmId, beat.beatId, file))
  }
  function drop(e) {
    e.preventDefault()
    const files = [...(e.dataTransfer?.files || [])].map((f) => window.ivstudio.media.pathFor(f)).filter((p) => /\.(png|jpe?g|webp|bmp)$/i.test(p || ''))
    if (!files.length) return
    if (!beat.source) act(() => L().setSource(filmId, beat.beatId, files[0])).then(() => addRefs(files.slice(1)))
    else addRefs(files)
  }
  // The writer from Settings → Prompt writer (Hermes when that's the choice) looks at the guide frame and the
  // references and proposes a finished-look prompt. The service saves it with prompt history for Undo and
  // shows the before/after diff here.
  const WRITER_NAMES = { hermes: 'Hermes', claude: 'Claude', codex: 'ChatGPT', local: 'The prompt writer' }
  const refine = async () => {
    setRefining(true)
    try {
      const before = prompt
      const out = await L().refinePrompt(filmId, beat.beatId, { note: noteDraft ?? beat.note })
      setPromptDraft(null)
      setProposal({ before, after: out.prompt, warnings: [...(out.warnings || []), ...(out.visionWarning ? [out.visionWarning] : [])] })
      notify(`${WRITER_NAMES[out?.engine] || 'The writer'} looked at the pictures and rewrote the prompt.`, 'info')
    } catch (e) {
      notify(e.message)
    } finally {
      setRefining(false)
    }
  }
  const makeVariants = async () => {
    setRefining(true)
    try {
      const out = await L().variants(filmId, beat.beatId, { note: noteDraft ?? beat.note })
      setVariants(out.variants || [])
      setProposal(null)
    } catch (e) {
      notify(e.message)
    } finally {
      setRefining(false)
    }
  }
  const lockLook = async (scope) => {
    try {
      const r = await L().lockLook(filmId, beat.beatId, { scope })
      notify(`Look locked across ${r.updated} other beat${r.updated === 1 ? '' : 's'} in this ${scope}.`, 'info')
    } catch (e) {
      notify(e.message)
    }
  }
  const craft = async (tool) => {
    setRefining(true)
    try {
      const before = prompt
      const out = await L().craftPrompt(filmId, beat.beatId, { tool, note: noteDraft ?? beat.note })
      setPromptDraft(null)
      setProposal({ before, after: out.prompt, warnings: out.warnings || [] })
    } catch (e) {
      notify(e.message)
    } finally {
      setRefining(false)
    }
  }
  const changeCinema = (next) => {
    const removed = beat.cinema.filter((c) => !next.some((n) => n.id === c.id))
    setPromptDraft(null)
    save({ cinema: next, prompt: withSetups(withoutSetups(prompt, removed), next) })
  }
  const families = status.families?.length ? status.families : [{ id: 'h3image', label: 'MiniMax H3 Image', models: status.models || [], edit: true, maxRefs: status.maxRefs || 16, sizes: status.sizes || [4, 8, 16], defaultMp: status.defaultMp || 4, tips: status.tips }]
  const fam = families.find((f) => f.id === beat.family) || families.find((f) => f.id === 'h3image') || families[0]
  const generating = beat.mode === 'generate'
  const shownRefs = generating ? beat.refs : beat.refs
  const canMake = !(off || !fam?.models?.length || (!generating && !beat.source) || !prompt.trim())

  return (
    <main className="ld-editor images-page create-v2">
      <div className="ld-beat-head">
        <div>
          <span className="mono small dim">{beat.external ? `ITEM · ${beat.title}` : `BEAT · ${beat.from}–${beat.to}s`}</span>
          <p className="small dim">{beat.external ? (generating ? 'Generate a new look frame from words and references.' : 'Repaint the guide image or video frame into the final look.') : `${beat.action || 'The approved moment.'}${beat.camera ? ` · ${beat.camera}` : ''}`}</p>
        </div>
        <span className={`ld-status ld-${beat.status}`}>{statusLabel(beat.status)}</span>
      </div>
      {beat.stale && <p className="notice">The guide changed after these images were made. They stay below for reference, but regenerate before approving or sending.</p>}
      {!fam?.models?.length && <p className="notice">No ready image model here yet — set one up in Settings → Setup. <button className="link-btn small" onClick={() => go('settings')}>Open Setup</button></p>}
      {fam && !generating && !fam.edit && <p className="notice">{fam.editNote || `${fam.label} can't edit a guide picture.`} Switch to <b>Generate new</b> or pick MiniMax H3 Image / Flux.</p>}

      <div className="create-layout">
        <div className="create-steps">
          <section className="create-step">
            {beat.external && (
              <div className="segmented" style={{ marginBottom: 10 }}>
                <button className={!generating ? 'on' : ''} disabled={off} onClick={() => save({ mode: 'edit' })}>Edit guide image / video frame</button>
                <button className={generating ? 'on' : ''} disabled={off} onClick={() => save({ mode: 'generate' })}>Generate new from words</button>
              </div>
            )}
            <StepHead n={1} title={generating ? 'Reference pictures (optional)' : beat.external ? 'The guide frame' : 'The beat frame'} sub={generating ? 'No guide frame needed — Hermes writes a new image prompt from your words and any references you attach here.' : beat.external ? 'The picture or video frame you want to look-develop. Its composition, camera and staging stay; the look changes. Add reference pictures to bring faces, wardrobe, places or props in from them.' : 'The 3D-blockout guide for this beat — your Blender render, or the storyboard frame. Its composition, camera and staging stay; the look changes. Add pictures to bring things in from them.'} />
            <div className="image-refs create-drop" onDragOver={(e) => e.preventDefault()} onDrop={drop}>
              {!generating && beat.source && (
                <div className="image-ref">
                  <img src={fileUrl(beat.source)} alt={beat.external ? 'Guide frame' : 'Blender beat frame'} />
                  <span className="mono small">Picture 1 · {beat.external ? (beat.sourceVideo ? `Video @ ${Math.round((beat.sourceVideo.at || 0) * 100)}%` : 'External') : 'Blender'}</span>
                  <button className="lora-chip-x" title="Take it out" disabled={off} onClick={() => act(() => L().setSource(filmId, beat.beatId, null))}>×</button>
                </div>
              )}
              {!generating && !beat.source && beat.storyboardImage && (
                <button className="image-ref add" disabled={off} onClick={() => act(() => L().useStoryboardFrame(filmId, beat.beatId), 'The storyboard frame is the guide now — refine the prompt, then repaint it photorealistically.')}>
                  <img src={fileUrl(beat.storyboardImage)} alt="Storyboard frame" />
                  <span>Use the storyboard frame</span>
                  <span className="small dim">the 3D-blockout render for this beat</span>
                </button>
              )}
              {shownRefs.map((r, i) => (
                <div key={r + i} className="image-ref">
                  <img src={fileUrl(r)} alt="" />
                  <span className="mono small">Picture {generating ? i + 1 : i + 2}</span>
                  <select
                    className="mono small"
                    value={beat.refRoles?.[r] || 'auto'}
                    disabled={off}
                    aria-label={`Role for Picture ${generating ? i + 1 : i + 2}`}
                    title="What this reference supplies — Hermes uses it to give every picture one job."
                    onChange={(e) => save({ refRoles: { ...(beat.refRoles || {}), [r]: e.target.value } })}
                  >
                    {PICTURE_ROLES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                  </select>
                  <button className="lora-chip-x" title="Take it out" disabled={off} onClick={() => act(() => L().removeRef(filmId, beat.beatId, r))}>×</button>
                </div>
              ))}
              {(generating ? shownRefs.length : pictures.length) < (fam?.maxRefs || status.maxRefs || 16) && (
                <button className="image-ref add" disabled={off} onClick={async () => {
                  const files = await window.ivstudio.files.pick('picture').catch((e) => (notify(e.message), []))
                  if (!generating && !beat.source && files?.length) {
                    await act(() => L().setSource(filmId, beat.beatId, files[0]))
                    return addRefs(files.slice(1))
                  }
                  addRefs(files)
                }}>
                  <DropIcon />
                  <span>{generating ? '+ Reference picture' : beat.source ? '+ Picture' : beat.external ? 'Upload guide image' : 'Upload Blender frame'}</span>
                  <span className="small dim">or drop one here</span>
                </button>
              )}
            </div>
          </section>

          <section className="create-step">
            <span className="wiz-field-head">
              <StepHead n={2} title="What it becomes" sub="The finished film frame: faces, wardrobe, materials, light, colour. Say what stays." />
              <span style={{ display: 'flex', gap: 10, flex: 'none', flexWrap: 'wrap' }}>
                {beat.customPrompt && <button className="link-btn mono small" disabled={off} onClick={() => act(() => L().updateBeat(filmId, beat.beatId, { prompt: null }), 'Back to the default prompt.')}>Reset</button>}
                {beat.canUndo && <button className="link-btn mono small" disabled={off || refining} title="Go back to the prompt before the last writer pass" onClick={() => act(async () => { await L().undoPrompt(filmId, beat.beatId); setPromptDraft(null); setProposal(null) }, 'Back to the earlier prompt.')}>Undo writer</button>}
                <button className="link-btn mono small" disabled={refining || off || (!generating && !beat.source)} title="Three versions — Faithful to previz, Cinematic light, Texture & lens" onClick={makeVariants}>3 variants</button>
                <button className="link-btn mono small" disabled={refining || off || (!generating && !beat.source)} title="The writer from Settings → Prompt writer (Hermes when that's the choice) looks at the pictures and rewrites the prompt for the final look" onClick={refine}>{refining ? 'The writer is looking…' : `Write / refine with ${writerLabel}`}</button>
              </span>
            </span>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <input
                style={{ flex: 1, minWidth: 220 }}
                value={noteDraft ?? beat.note}
                disabled={off || refining}
                placeholder="Optional director's note — e.g. 'wet asphalt, warm tungsten inside the shelter, keep the yellow raincoat'"
                aria-label="Director's note"
                onChange={(e) => setNoteDraft(e.target.value)}
                onBlur={() => noteDraft !== null && noteDraft !== beat.note && save({ note: noteDraft })}
                onKeyDown={(e) => e.key === 'Enter' && (noteDraft ?? beat.note)?.trim() && !refining && !off && craft('note')}
              />
              <button className="btn btn-small" disabled={off || refining || !(noteDraft ?? beat.note)?.trim() || !prompt.trim()} title="Apply the director's note to the current prompt" onClick={() => craft('note')}>Apply note</button>
              <button className="btn btn-small" disabled={off || refining || !prompt.trim()} title="Shorter by about a third, every visual fact kept" onClick={() => craft('tighten')}>Tighten</button>
              <button className="btn btn-small" disabled={off || refining || !prompt.trim()} title="More specific light, lens, texture and atmosphere" onClick={() => craft('enrich')}>Enrich</button>
              <button className="btn btn-small" disabled={off || refining || !prompt.trim()} title="Just the strongest core in the fewest words" onClick={() => craft('distill')}>Distill</button>
            </div>
            {beat.lookDna && (
              <div className="ld-look-dna small">
                {!!beat.lookDna.palette?.length && (
                  <span className="ld-swatches">
                    {beat.lookDna.palette.map((c) => <i key={c} className="ld-swatch" style={{ background: c }} title={c} />)}
                  </span>
                )}
                <span className="dim">{[beat.lookDna.summary, beat.lookDna.lighting, beat.lookDna.materials].filter(Boolean).join(' · ')}</span>
                <span style={{ display: 'inline-flex', gap: 8, marginLeft: 8 }}>
                  <button className="link-btn mono small" disabled={off} title={beat.external ? "Copy this look's Cinema setups, look LoRAs, shared references and Look DNA to the other items in this project" : "Copy this look's Cinema setups, look LoRAs, shared references and Look DNA to the other beats of this shot"} onClick={() => lockLook('shot')}>{beat.external ? 'Lock across items' : 'Lock across shot'}</button>
                  {!beat.external && <button className="link-btn mono small" disabled={off} title="Copy this look across the whole scene" onClick={() => lockLook('scene')}>Lock across scene</button>}
                </span>
              </div>
            )}
            {proposal && (
              <div className="enhance-preview">
                <PromptDiff before={proposal.before} after={proposal.after} />
                {proposal.warnings.length > 0 && <ul className="small pink">{proposal.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
                <div className="beat-actions">
                  <button className="btn btn-small" onClick={() => { save({ prompt: proposal.after }); setPromptDraft(null); setProposal(null) }}>Use this prompt</button>
                  <button className="link-btn mono small" onClick={() => setProposal(null)}>Dismiss</button>
                </div>
              </div>
            )}
            {variants && (
              <div className="craft-variants">
                {variants.map((v, i) => (
                  <div key={i} className="craft-variant">
                    <div className="craft-variant-head">
                      <span className="mono small">{v.label}</span>
                      <button className="btn btn-small" onClick={() => { save({ prompt: v.prompt }); setPromptDraft(null); setVariants(null) }}>Use this one</button>
                    </div>
                    <p className="small">{v.prompt}</p>
                  </div>
                ))}
                <button className="link-btn mono small" onClick={() => setVariants(null)}>Keep the prompt as it is</button>
              </div>
            )}
            <textarea
              className="prompt image-prompt"
              value={prompt}
              disabled={off || refining}
              aria-label="What it becomes"
              onChange={(e) => setPromptDraft(e.target.value)}
              onBlur={() => promptDraft !== null && promptDraft !== beat.prompt && save({ prompt: promptDraft })}
            />
            <CinemaChips value={beat.cinema} onChange={changeCinema} onOpen={() => setCinemaOpen(true)} />
            {cinemaOpen && <CinemaPicker value={beat.cinema} onChange={changeCinema} onClose={() => setCinemaOpen(false)} />}
            {(fam?.tips || status.tips) && (
              <details className="image-tips small">
                <summary className="mono">How to write for {fam?.label || 'MiniMax H3 Image'}</summary>
                <p className="dim">{fam?.tips || status.tips}</p>
              </details>
            )}
          </section>

          <section className="create-step">
            <StepHead n={3} title="LoRAs" sub={`LoRAs for ${fam?.label || 'MiniMax H3 Image'}: a look, a style, a person.`} />
            <div className="lora-tray">
              {beat.loras.map((l, i) => {
                const info = loraInfo(l.name)
                return (
                  <div key={l.name} className="lora-chip">
                    <LoraThumb className="small" preview={info?.prefs?.picture ? { file: info.prefs.picture, type: 'image' } : info?.civitai?.preview} label={loraTitle(l.name)} mature={info?.civitai?.mature} />
                    <div className="lora-chip-body">
                      <span className="lora-chip-name" title={l.name}>{info?.civitai?.name || loraTitle(l.name)}</span>
                      <div className="lora-chip-strength">
                        <input type="range" min={0} max={1.5} step={0.05} value={l.strength} disabled={off} onChange={(e) => save({ loras: beat.loras.map((x, j) => (j === i ? { ...x, strength: Number(e.target.value) } : x)) })} />
                        <span className="mono small">{Number(l.strength).toFixed(2)}</span>
                      </div>
                    </div>
                    <button className="lora-chip-x" title="Take it off" disabled={off} onClick={() => save({ loras: beat.loras.filter((_, j) => j !== i) })}>×</button>
                  </div>
                )
              })}
              <button className="lora-add" disabled={off} onClick={() => setPicking(true)}>+ Add LoRA</button>
            </div>
            {beat.loras.some((l) => loraInfo(l.name)?.family && loraInfo(l.name).family !== fam?.id) && (
              <p className="small pink">Some attached LoRAs are marked for a different model family than {fam?.label}. Switching the model clears them; take off any that don't belong.</p>
            )}
            {picking && <LoraPicker family={fam?.id || 'h3image'} notify={notify} go={go} onClose={() => setPicking(false)} onPick={addLora} />}
          </section>

          <section className="create-step">
            <StepHead n={4} title="Model, size and how many" sub={generating ? 'Pick the image model and the shape of the new frame.' : 'An edit keeps the guide’s shape. Bigger takes more memory.'} />
            <div className="create-grid" style={{ marginBottom: 10 }}>
              <div className="create-field">
                <span className="create-label mono">Image model</span>
                <select
                  value={fam?.id || 'h3image'}
                  disabled={off}
                  onChange={(e) => {
                    const hadLoras = beat.loras.length > 0
                    save({ family: e.target.value })
                    if (hadLoras) notify('Model changed — cleared the previous model’s LoRAs. Pick LoRAs for the new model.', 'info')
                  }}
                >
                  {families.map((f) => <option key={f.id} value={f.id}>{f.label}{!f.edit ? ' (generate only)' : ''}</option>)}
                </select>
              </div>
              {(fam?.models?.length || 0) > 1 && (
                <div className="create-field">
                  <span className="create-label mono">Checkpoint</span>
                  <select value={beat.model || fam.models[0]} disabled={off} onChange={(e) => save({ model: e.target.value })}>
                    {fam.models.map((m) => <option key={m} value={m}>{shortName(m)}</option>)}
                  </select>
                </div>
              )}
            </div>
            <div className="create-grid">
              <div className="create-field">
                <span className="create-label mono">Size</span>
                <div className="segmented">
                  {(fam?.sizes || status.sizes || [4, 8, 16]).map((m) => (
                    <button key={m} className={beat.megapixels === m ? 'on' : ''} disabled={off} onClick={() => save({ megapixels: m })}>{m} MP</button>
                  ))}
                </div>
              </div>
              <div className="create-field">
                <span className="create-label mono">How many</span>
                <div className="segmented">
                  {[1, 2, 3, 4].map((k) => (
                    <button key={k} className={beat.count === k ? 'on' : ''} disabled={off} onClick={() => save({ count: k })}>{k}</button>
                  ))}
                </div>
              </div>
              <div className="create-field">
                <span className="create-label mono">Seed</span>
                <div className="seed">
                  <input type="number" min={0} value={beat.seed ?? ''} placeholder="Random" disabled={off} onChange={(e) => save({ seed: e.target.value === '' ? null : Number(e.target.value) })} aria-label="Seed" />
                  <button className="seed-roll" disabled={off} onClick={() => save({ seed: Math.floor(Math.random() * 2 ** 31) })} title="A new seed" aria-label="A new seed">⟳</button>
                </div>
              </div>
            </div>
            <div className={`more-settings ${more ? 'open' : ''}`}>
              <button type="button" className="more-settings-toggle mono" onClick={() => setMore(!more)} aria-expanded={more}>
                {more ? '−' : '+'} More: {fam?.noNegative === false ? 'negative prompt, steps, CFG' : 'steps, CFG'}
                <span className="dim">{[beat.negative && 'negative', beat.steps && `${beat.steps} steps`, beat.cfg != null && `CFG ${beat.cfg}`].filter(Boolean).join(' · ')}</span>
              </button>
              {more && (
                <div className="more-settings-body">
                  {fam?.noNegative === false && (
                    <div className="create-field">
                      <span className="create-label mono">Negative prompt</span>
                      <input value={beat.negative} placeholder="What to keep out (used when CFG is above 1)" disabled={off} onChange={(e) => save({ negative: e.target.value })} />
                    </div>
                  )}
                  <div className="create-grid">
                    <div className="create-field">
                      <span className="create-label mono">Steps</span>
                      <input type="number" min={1} max={100} value={beat.steps ?? ''} placeholder={fam?.steps ? `${fam.steps} (default)` : 'Model default'} disabled={off} onChange={(e) => save({ steps: e.target.value === '' ? null : Number(e.target.value) })} />
                    </div>
                    <div className="create-field">
                      <span className="create-label mono">CFG</span>
                      <input type="number" min={0} max={20} step={0.1} value={beat.cfg ?? ''} placeholder={fam?.cfg != null ? `${fam.cfg} (default)` : 'Model default'} disabled={off} onChange={(e) => save({ cfg: e.target.value === '' ? null : Number(e.target.value) })} />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>

        <aside className="shot-card" aria-label="Your picture">
          <div className="shot-card-head mono">
            <span>Your picture</span>
            <span className="dim">{generating ? 'Generate' : 'Edit'}</span>
          </div>
          {beat.source && !generating ? <img className="shot-frame" src={fileUrl(beat.source)} alt="Guide frame" /> : <div className="ld-empty">{generating ? 'New frame' : 'No frame yet'}<span className="small dim">{generating ? 'Made from your prompt and references' : beat.external ? 'Pick an image or video above' : 'Upload the beat’s Blender frame'}</span></div>}
          <dl className="shot-facts">
            <div>
              <dt>Model</dt>
              <dd>{fam?.models?.length ? `${fam.label} · ${shortName(beat.model || fam.models[0])}` : 'Not ready'}</dd>
            </div>
            {beat.loras.length > 0 && (
              <div>
                <dt>LoRAs</dt>
                <dd>{beat.loras.map((l) => loraInfo(l.name)?.civitai?.name || loraTitle(l.name)).join(', ')}</dd>
              </div>
            )}
            <div>
              <dt>Pictures</dt>
              <dd>{beat.source ? `${pictures.length}` : <span className="pink">none yet</span>}</dd>
            </div>
            <div>
              <dt>Size</dt>
              <dd>about {beat.megapixels} MP · {beat.aspect || '16:9'}</dd>
            </div>
            <div>
              <dt>Makes</dt>
              <dd>{beat.count} · seed {beat.seed ?? 'random'}</dd>
            </div>
          </dl>
          <button className="btn btn-primary shot-card-go" disabled={!canMake} onClick={() => act(() => L().generate(filmId, beat.beatId))}>
            {running ? 'Making…' : `Make ${beat.count} picture${beat.count > 1 ? 's' : ''}`}
          </button>
          {running && <button className="btn btn-small" onClick={() => act(() => L().cancel(filmId), 'Cancelled.')}>Cancel</button>}
        </aside>
      </div>

      <section className="audio-section image-gallery">
        <div className="audio-section-head">
          <h2>
            {beat.external ? 'This item’s pictures' : 'This beat’s pictures'} <span className="count">{beat.history.length}</span>
          </h2>
          <span className="small dim">Nothing is deleted — any picture can be a reference for the next run.</span>
        </div>
        {!beat.history.length && <p className="small dim">{generating ? 'No pictures yet. Describe the frame, write the prompt, and make pictures.' : 'No pictures yet. Add the guide frame, write what it becomes, and make pictures.'}</p>}
        {!!beat.history.length && (
          <div className="image-thumbs ld-history">
            {beat.history.map((h, i) => (
              <button key={`${h.file}-${i}`} className={`image-thumb ld-thumb ${picked === i ? 'on' : ''}`} onClick={() => setPicked(i)} title={`${h.model ? shortName(h.model) : ''}${h.seed != null ? ` · seed ${h.seed}` : ''}${h.megapixels ? ` · ${h.megapixels} MP` : ''}`}>
                <img src={fileUrl(h.file)} alt={`Generation ${i + 1}`} loading="lazy" />
                {beat.approved === i && <span className="ld-badge mono small">approved</span>}
                {!h.current && <span className="ld-badge ld-badge-stale mono small">stale</span>}
              </button>
            ))}
          </div>
        )}
        {item && (
          <div className="ld-picked">
            <button className="ld-picked-view" title="Open it large: zoom with the wheel, drag to pan" onClick={() => setZoomed(true)}>
              <img className="ld-frame" src={fileUrl(item.file)} alt="Selected generation" />
              <span className="ld-zoom-hint mono small">Click to zoom</span>
            </button>
            <div className="ld-picked-side">
              <p className="small dim ld-prov">{[item.model && `Model ${shortName(item.model)}`, item.seed != null && `seed ${item.seed}`, item.megapixels && `${item.megapixels} MP`, item.loras?.length && `${item.loras.length} LoRA${item.loras.length === 1 ? '' : 's'}`, item.refs?.length && `${item.refs.length} ref${item.refs.length === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}</p>
              <p className="small dim ld-prompt">{item.prompt}</p>
              <div className="ld-row">
                <button className="btn btn-small" onClick={() => setZoomed(true)} title="Zoom and pan it in this window">View</button>
                <button className="btn btn-small" disabled={off || !item.current || beat.approved === picked} onClick={() => act(() => L().approve(filmId, beat.beatId, picked), 'Image approved.')}>
                  {beat.approved === picked ? 'Approved' : 'Approve'}
                </button>
                <button className="btn btn-small" disabled={off || beat.refs.includes(item.file)} onClick={() => act(() => L().addRef(filmId, beat.beatId, item.file), 'Added as Picture ' + (beat.refs.length + 2) + ' for the next run.')} title="Use this picture as a reference for the next generation">
                  + ref
                </button>
                <button className="btn btn-small" disabled={off} onClick={() => onSendRef(item.file)} title="Add this picture to Create's references on the video side (the form stays as it is)">
                  Send as reference
                </button>
                <button className="btn btn-small btn-primary" disabled={off || beat.approved == null || beat.stale} onClick={onSend} title={beat.external ? 'Open the approved look-dev frame in Create as the video’s first frame' : 'Make the approved picture the shot’s opening frame and open Create'}>
                  {beat.external ? 'Use as first frame' : 'Send to video'}
                </button>
              </div>
              {beat.sentAt && <p className="small dim">{beat.external ? 'Sent to Create as the first frame.' : 'Sent to video — this picture opens the shot in Create.'}</p>}
            </div>
          </div>
        )}
      </section>
      {zoomed && item && <ZoomViewer beat={beat} index={picked} onIndex={setPicked} onClose={() => setZoomed(false)} act={act} filmId={filmId} off={off} onSend={onSend} />}
    </main>
  )
}

export default function LookDev({ notify, filmShotToCreate, pictureToShot, go, openBlender, lookdevRefToCreate }) {
  const [films, setFilms] = useState([])
  const [externalProjects, setExternalProjects] = useState([])
  const [filmId, setFilmId] = useState('')
  const [view, setView] = useState(null)
  const [status, setStatus] = useState(null)
  const [beatId, setBeatId] = useState(null)
  const [busy, setBusy] = useState('')
  const [tab, setTab] = useState('work') // work | progress
  const [newProjectName, setNewProjectName] = useState(null)
  const [guideAt, setGuideAt] = useState(0.1)
  const [titleDraft, setTitleDraft] = useState(null)
  const [lookDraft, setLookDraft] = useState(null)
  const [bookSource, setBookSource] = useState('')

  const refreshExternal = () => L().listExternal().then(setExternalProjects, () => {})

  const load = async (id = filmId) => {
    if (!id) return
    try {
      const v = await L().get(id)
      setView(v)
      setBeatId((current) => {
        const all = v.acts.flatMap((a) => a.scenes.flatMap((sc) => sc.shots.flatMap((sh) => sh.beats.map((b) => b.beatId))))
        return all.includes(current) ? current : all[0] || null
      })
    } catch (e) { notify(e.message) }
  }

  useEffect(() => {
    P().list().then((list) => {
      setFilms(list)
      if (list[0]) setFilmId((id) => id || list[0].id)
    }, (e) => notify(e.message))
    refreshExternal()
    L().status().then(setStatus, (e) => notify(e.message))
  }, [])
  useEffect(() => { if (filmId && filmId !== '__new_external__') load() }, [filmId])
  useEffect(() => {
    const offLook = L().onChanged(() => { refreshExternal(); if (filmId && filmId !== '__new_external__') load() })
    const offFilm = P().onChanged((event) => event.id === filmId && load())
    return () => (offLook(), offFilm())
  }, [filmId])

  const beat = useMemo(() => {
    if (!view || !beatId) return null
    for (const act of view.acts) for (const scene of act.scenes) for (const shot of scene.shots) {
      const found = shot.beats.find((b) => b.beatId === beatId)
      if (found) return found
    }
    return null
  }, [view, beatId])
  useEffect(() => {
    setGuideAt(beat?.sourceVideo?.at ?? 0.1)
    setTitleDraft(null)
  }, [beat?.beatId, beat?.sourceVideo?.at])
  useEffect(() => {
    setLookDraft(null)
    setBookSource('')
  }, [filmId])
  const running = !!view?.running
  const isExternal = !!view?.external
  const items = isExternal ? view.acts[0]?.scenes[0]?.shots[0]?.beats || [] : []
  const headerFam = (status?.families || []).find((f) => f.id === (beat?.family || 'h3image'))
  const readyCount = (status?.families || []).length

  async function act(fn, success = null) {
    setBusy('work')
    try {
      const result = await fn()
      if (success) notify(success, 'info')
      return result
    } catch (e) {
      notify(e.message)
    } finally {
      await Promise.all([load(), refreshExternal()])
      setBusy('')
    }
  }
  const createExternal = () => act(async () => {
    const r = await L().createExternal(newProjectName)
    setNewProjectName(null)
    await refreshExternal()
    setFilmId(r.id)
    setTab('work')
  }, 'External project created — add an image or a video frame to look-develop.')
  const addExternalItem = () => act(async () => {
    const [file] = await window.ivstudio.files.pick('guide').catch((e) => (notify(e.message), []))
    if (!file) return
    await L().addExternalItem(filmId, { file })
    const v = await L().get(filmId)
    const added = v.acts[0].scenes[0].shots[0].beats.at(-1)
    if (added?.source && !added.customPrompt) {
      notify('Guide added — the writer is drafting the first look prompt…', 'info')
      try {
        await L().refinePrompt(filmId, added.beatId, {})
      } catch {
        // the writer may not be set up yet; the board is ready for a manual pass
      }
    }
  }, 'Added to the external project.')
  const briefScene = (scene) => act(async () => {
    const ids = scene.shots.flatMap((s) => s.beats).filter((b) => b.source).map((b) => b.beatId)
    if (!ids.length) return notify('Upload guide frames for this scene’s beats first.')
    const res = await L().briefBeats(filmId, ids, {})
    const okCount = res.filter((r) => r.ok).length
    const failed = res.filter((r) => !r.ok)
    if (failed.length) notify(`Briefed ${okCount} of ${ids.length} beats — ${failed[0].error}`, 'info')
  }, `Briefed the scene's beats with the writer.`)
  const sendKeyframes = (shot) => act(async () => {
    const frames = shot.beats
      .map((b, i) => ({ beat: b, index: i }))
      .filter(({ beat: b }) => b.approvedFile && !b.stale)
      .slice(0, 6)
    if (frames.length < 2) return
    const span = Math.max(1, Number(shot.seconds) || frames.at(-1).beat.to || frames.length * 2)
    const positions = frames.map(({ beat: b }, i) => (i === 0 ? 0 : i === frames.length - 1 ? Math.round(span * 24) : Math.round(((b.from + b.to) / 2) * 24)))
    lookdevRefToCreate?.({
      files: frames.map(({ beat: b }) => b.approvedFile),
      keyframes: { positions },
      lookDna: frames.find(({ beat: b }) => b.lookDna)?.lookDna || null
    })
  }, `Sent ${shot.beats.filter((b) => b.approvedFile && !b.stale).length} approved frames to Create as one-take keyframes.`)
  const sendToVideo = (target) => act(async () => {
    const used = await L().useImage(filmId, target.beatId)
    if (target.external) {
      pictureToShot({ file: used.file, lookDna: target.lookDna || null })
      return
    }
    const request = await P().createRequest(filmId, used.shotId)
    if (target.lookDna && request?.request?.media?.[0]) request.request.media[0].lookdev = { file: used.file, lookDna: target.lookDna }
    filmShotToCreate(request)
  }, isExternal ? 'The approved look-dev frame opens in Create as the first frame.' : 'The approved picture opens this shot in Create.')

  const currentFilmName = isExternal ? view.name : films.find((f) => f.id === filmId)?.name

  return (
    <div className="sb-page ld-page">
      <header className="sb-toolbar">
        <div><span className="mono small dim">LOOK DEVELOPMENT</span><h2>{currentFilmName || 'Choose a film or external project'}</h2></div>
        <label className="sb-film-select">Project <select value={filmId} onChange={(e) => { if (e.target.value === '__new_external__') setNewProjectName(''); else setFilmId(e.target.value) }}>
          {films.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          <optgroup label="External projects">
            <option value="__new_external__">+ New external project…</option>
            {externalProjects.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.count})</option>)}
          </optgroup>
        </select></label>
        <span
          className={`ld-status ${headerFam?.models?.length ? 'ld-ready' : readyCount ? 'ld-ready' : 'ld-error'}`}
          title={headerFam && !headerFam.models?.length ? headerFam.editNote || `${headerFam.label} isn't set up yet` : `${readyCount} image model${readyCount === 1 ? '' : 's'} ready`}
        >
          {status ? (headerFam?.models?.length ? `${headerFam.label} · ready` : readyCount ? `${readyCount} image models ready` : 'No image model ready') : 'Checking image models…'}
        </span>
        <span className="sb-spacer" />
        {!isExternal && (
          <div className="segmented">
            <button className={tab === 'work' ? 'on' : ''} onClick={() => setTab('work')}>Work</button>
            <button className={tab === 'progress' ? 'on' : ''} onClick={() => setTab('progress')}>Progress</button>
          </div>
        )}
        {running && <button className="btn btn-small" onClick={() => act(() => L().cancel(filmId), 'Cancelled.')}>Cancel</button>}
        {!isExternal && <button className="btn btn-small" disabled={!filmId} onClick={() => openBlender({ filmId, sceneId: view?.acts.flatMap((a) => a.scenes).find((sc) => sc.shots.some((sh) => sh.beats.some((b) => b.beatId === beatId)))?.id })}>Blender</button>}
      </header>

      {newProjectName !== null && (
        <div className="notice" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <strong>External project</strong>
          <input
            autoFocus
            value={newProjectName}
            placeholder="Name (e.g. Client ad, external music video)"
            aria-label="External project name"
            onChange={(e) => setNewProjectName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && createExternal()}
          />
          <button className="btn btn-small btn-primary" disabled={!!busy} onClick={createExternal}>Create</button>
          <button className="link-btn mono small" onClick={() => setNewProjectName(null)}>Cancel</button>
          <span className="small dim">Standalone image/video look-dev — no film or script needed.</span>
        </div>
      )}

      {!films.length && !externalProjects.length && newProjectName === null && (
        <p className="dim">Pick a film above, or choose <b>+ New external project…</b> to look-develop any image or video frame on its own.</p>
      )}

      {view && isExternal && (
        <div className="ld-filter" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <div className="ld-cells">
            {items.map((b, i) => (
              <button
                key={b.beatId}
                className={`btn btn-small ${b.beatId === beatId ? 'btn-primary' : ''}`}
                title={`${b.title} · ${statusLabel(b.status)}`}
                onClick={() => setBeatId(b.beatId)}
              >
                {i + 1}. {b.title}
              </button>
            ))}
            <button className="btn btn-small" disabled={!!busy} onClick={addExternalItem}>+ Image or video</button>
            <button className="btn btn-small" disabled={!!busy} onClick={() => act(async () => { await L().addExternalItem(filmId, {}); const v = await L().get(filmId); const first = v.acts[0].scenes[0].shots[0].beats.at(-1); if (first) await L().updateBeat(filmId, first.beatId, { mode: 'generate' }) }, 'New Generate board added.')}>+ From words</button>
          </div>
          <label className="sb-field">
            <span className="mono small dim">Shape</span>
            <select value={view.aspect || '16:9'} onChange={(e) => act(() => L().updateExternal(filmId, { aspect: e.target.value }))}>
              {['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'].map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
          <button
            className="link-btn mono small danger"
            onClick={async () => {
              if (await ask({ title: `Delete "${view.name}"?`, message: 'The external project and its look-dev boards leave Techlit Studio. Generated pictures already sent to Create stay in the Library.', confirm: 'Delete project', danger: true })) {
                await act(() => L().removeExternal(filmId))
                await refreshExternal()
                setFilmId(films[0]?.id || '')
              }
            }}
          >
            Delete project
          </button>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', flexBasis: '100%' }}>
            <span className="mono small dim">Project look</span>
            <input
              style={{ flex: 1, minWidth: 180 }}
              value={lookDraft ?? view.lookNotes ?? ''}
              placeholder="Overall look notes — e.g. 'moody naturalism, teal shadows, warm skin'"
              aria-label="Project look notes"
              onChange={(e) => setLookDraft(e.target.value)}
              onBlur={() => lookDraft !== null && lookDraft !== (view.lookNotes || '') && act(() => L().updateExternal(filmId, { lookNotes: lookDraft }))}
            />
            <input
              style={{ flex: 1, minWidth: 180 }}
              value={bookSource}
              placeholder="Or name a look / film feel to make a lookbook…"
              aria-label="Lookbook source"
              onChange={(e) => setBookSource(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && bookSource.trim() && act(() => L().externalLookbook(filmId, bookSource))}
            />
            <button className="btn btn-small" disabled={!!busy || !bookSource.trim()} onClick={() => act(() => L().externalLookbook(filmId, bookSource), 'Lookbook saved to this project.')}>Make lookbook</button>
          </div>
          {view.lookbook && (
            <p className="small dim" style={{ flexBasis: '100%', margin: 0 }}>
              Lookbook: {Object.entries(view.lookbook.fields || {}).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(' · ')}
              <button className="link-btn mono small" style={{ marginLeft: 8 }} onClick={() => act(() => L().updateExternal(filmId, { lookbook: null }))}>Remove</button>
            </p>
          )}
        </div>
      )}

      {view && isExternal && beat && (
        <div className="notice" style={{ display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="mono small dim">Item</span>
            <input
              value={titleDraft ?? beat.title}
              aria-label="Item title"
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={() => titleDraft !== null && titleDraft !== beat.title && act(() => L().updateBeat(filmId, beat.beatId, { title: titleDraft }))}
            />
            <button
              className="btn btn-small"
              disabled={!!busy}
              onClick={() => act(async () => {
                const [file] = await window.ivstudio.files.pick('guide').catch((e) => (notify(e.message), []))
                if (!file) return
                await L().setExternalGuide(filmId, beat.beatId, { file, at: guideAt })
              }, 'Guide frame updated.')}
            >
              {beat.source ? 'Replace image / video' : 'Pick image or video'}
            </button>
            <button
              className="link-btn mono small danger"
              disabled={!!busy}
              onClick={() => act(async () => { await L().removeExternalItem(filmId, beat.beatId); setBeatId(null) }, 'Item removed.')}
            >
              Remove item
            </button>
          </div>
          {beat.sourceVideo && (
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="mono small dim" title={beat.sourceVideo.file}>Video frame · {beat.sourceVideo.file.split(/[\\/]/).pop()}</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={guideAt}
                aria-label="Frame position in video"
                style={{ flex: 1, minWidth: 140 }}
                onChange={(e) => setGuideAt(Number(e.target.value))}
              />
              <span className="mono small">{Math.round(guideAt * 100)}%</span>
              <button
                className="btn btn-small"
                disabled={!!busy || Math.abs(guideAt - (beat.sourceVideo.at || 0)) < 0.001}
                onClick={() => act(() => L().setExternalGuide(filmId, beat.beatId, { file: beat.sourceVideo.file, at: guideAt }), 'New frame extracted — regenerate the look for this frame.')}
              >
                Use this frame
              </button>
            </div>
          )}
        </div>
      )}

      {view && !isExternal && tab === 'work' && <FilterBar acts={view.acts} beatId={beatId} onSelect={setBeatId} />}
      {view && !isExternal && tab === 'progress' ? (
        <ProgressView films={films} filmId={filmId} onFilm={setFilmId} acts={view.acts} onOpenBeat={(id) => { setBeatId(id); setTab('work') }} onBriefScene={briefScene} onSendKeyframes={sendKeyframes} busy={busy} />
      ) : beat && status ? (
        <BeatEditor filmId={filmId} beat={beat} status={status} running={running} busy={busy} act={act} notify={notify} go={go} onSend={() => sendToVideo(beat)} onSendRef={(file) => lookdevRefToCreate?.({ file, lookDna: beat.lookDna || null })} />
      ) : (
        <main className="ld-editor">
          {isExternal ? (
            <div className="create-step" style={{ maxWidth: 620 }}>
              <h3>What do you want to look-develop?</h3>
              <p className="small dim">This external project stands on its own — no film or Blender scene needed. Pick a starting point:</p>
              <div className="beat-actions" style={{ marginTop: 12 }}>
                <button className="btn btn-primary" disabled={!!busy} onClick={addExternalItem}>Edit an image or video frame</button>
                <button
                  className="btn"
                  disabled={!!busy}
                  onClick={() => act(async () => {
                    await L().addExternalItem(filmId, {})
                    const v = await L().get(filmId)
                    const last = v.acts[0].scenes[0].shots[0].beats.at(-1)
                    if (last) await L().updateBeat(filmId, last.beatId, { mode: 'generate' })
                  }, 'Board ready — describe the frame or press Write / refine with writer.')}
                >
                  Generate a new image from words
                </button>
              </div>
              <p className="small dim" style={{ marginTop: 10 }}>Then pick your image model (MiniMax H3 Image, Flux, Krea, Qwen, ChatGPT Images…), add references and LoRAs, let Hermes write the prompt, generate, approve, and send it to Create.</p>
            </div>
          ) : (
            <p className="dim">Pick a beat above. Each shot’s chips show its steps: prompt, beat frame, generated, approved, sent to video.</p>
          )}
        </main>
      )}
    </div>
  )
}
