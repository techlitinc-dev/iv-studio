import { useEffect, useState } from 'react'
import { SPEEDS, SPEED_IDS } from '../../../service/speed'
import { Step, Choices, Summary, SummaryDock, SummaryFrame } from './FlowKit'
import Stage from './Stage'

// Render queue: ordinary shots and upscales, plus offline-prepared Muse Director workflows at saved revisions.
// The person explicitly starts the cloud GPU; the queue shuts it down when its work ends.
const TAKES = [
  [1, '1 take', 'Quickest; reroll later if it misses'],
  [2, '2 takes', 'A choice per shot'],
  [3, '3 takes', 'The full hunt, slowest']
]
const QUALITIES = SPEED_IDS.map((id) => [id, SPEEDS[id].label, SPEEDS[id].say])
const MODES = [
  ['previz', 'Previz render', 'Hunt takes for the picked shots — fast, small, for judging the film'],
  ['final', 'Final render', 'New shots: takes, then finish take 1. Filmed shots: straight to the finish']
]
// saved shots only: upscale the best take of each shot's latest run, all with one common setup
const UPSCALE_MODE = ['upscale', 'Upscale', 'Preview to upscale: the best take of each shot’s latest run, all with one common setup']
const MUSE_MODE = ['muse', 'Muse Director', 'Run the saved scene and shot Director workflows you edited locally, back to back on RunPod']
const DLSS_STYLES = ['Default', 'Natural', 'Cinematic']
const fmtDur = (s) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : s >= 60 ? `${Math.round(s / 60)} min` : `${Math.round(s)} s`)
const fmtClock = (ms) => {
  const s = Math.max(0, Math.round((ms || 0) / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}
const museKey = (filmId, sceneId, shotId = null) => `${filmId}:${sceneId}:${shotId || 'scene'}`
const itemKey = (i) => i.key || museKey(i.filmId, i.sceneId, i.workflowScope === 'shot' ? i.shotId : null)
const IN_FLIGHT_STATUSES = ['rendering', 'finishing', 'upscaling']

export default function OvernightQueue({ notify, setup, ownCloud, openShot }) {
  const remote = !!setup?.remote
  const [films, setFilms] = useState([]) // [{ key: 'feature:id' | 'project:id', name, group }]
  const [filmId, setFilmId] = useState('') // 'saved' or a film key
  const [mode, setMode] = useState('previz')
  const [takes, setTakes] = useState(2)
  const [speed, setSpeed] = useState('balanced')
  const [retakes, setRetakes] = useState(false)
  // the upscale queue's one common setup for every shot: the sharpener and its size
  const [up, setUp] = useState({ engine: 'seedvr2', resolution: 1080, scale: 2, strength: 0.8, style: 'Default', detail: 0 })
  const setU = (patch) => setUp((u) => ({ ...u, ...patch }))
  // the director's own take per shot (upscale), over the ranking's best: { shotId: candidate }
  const [takePicks, setTakePicks] = useState({})
  // saved queue: skip shots that already have takes; chain: each shot continues the previous shot's take
  const [skipFilmed, setSkipFilmed] = useState(false)
  const [chain, setChain] = useState(false)
  // how many shots render at once (saved and upscale only; a chain is single file)
  const [parallel, setParallel] = useState(1)
  const [sound, setSound] = useState(true)
  const [pending, setPending] = useState(null) // { items, estimate }
  const [picked, setPicked] = useState(() => new Set()) // the shots in the queue, by shotId
  const [q, setQ] = useState(null) // the queue's live state
  const [gpu, setGpu] = useState(null) // the cloud GPU's usage read (cloud:usage), when rendering on the cloud
  const [starting, setStarting] = useState(false)
  // Muse Director mode: saved scene/shot workflows across every film, the picked keys, and the up-front RunPod check
  const [museFilms, setMuseFilms] = useState(null)
  const [musePicked, setMusePicked] = useState(() => new Set())
  const [preflight, setPreflight] = useState(null)
  const [preparing, setPreparing] = useState(false)
  const [now, setNow] = useState(Date.now())
  // the sounds switch is the app's soundEffects setting (Settings), so the GPU-ready sound follows it too
  useEffect(() => {
    window.ivstudio.settings.get().then((s) => setSound(s.soundEffects !== false), () => {})
  }, [])
  const setSoundSaved = (on) => {
    setSound(on)
    window.ivstudio.settings.set({ soundEffects: on }).catch(() => {})
  }
  // the cloud GPU's state, for the Start row: polled, never woken by the poll (cloud:usage only lists)
  useEffect(() => {
    if (!remote) return
    let live = true
    const poll = () => window.ivstudio.cloud.usage().then((u) => live && setGpu(u), () => {})
    poll()
    const t = setInterval(poll, 10000)
    return () => {
      live = false
      clearInterval(t)
    }
  }, [remote])
  const gpuUp = !remote || !!gpu?.hosted || !!gpu?.running?.length
  async function startGpu() {
    setStarting(true)
    try {
      const w = await window.ivstudio.cloud.wake()
      notify(`Cloud GPU ready${w.gpu ? ` (${w.gpu.replace(/^cuda:\d+ /, '').replace(/ : \w+$/, '')})` : ''} in ${w.seconds} s.`, 'ok')
      setGpu(await window.ivstudio.cloud.usage().catch(() => null))
    } catch (err) {
      notify(err.message)
    } finally {
      setStarting(false)
    }
  }
  useEffect(() => {
    ;(async () => {
      const [fs, ps] = await Promise.all([window.ivstudio.features.list().catch(() => []), window.ivstudio.productions.list().catch(() => [])])
      const full = await Promise.all(fs.map((f) => window.ivstudio.features.get(f.id).catch(() => null)))
      const inFeature = new Set(full.filter(Boolean).flatMap((f) => (f.sequences || []).map((s) => s.id)))
      const list = [
        { key: 'saved', name: 'Saved shots', group: 'Create' },
        ...fs.map((f) => ({ key: `feature:${f.id}`, name: f.name, group: 'Feature films' })),
        ...ps.filter((p) => !inFeature.has(p.id)).map((p) => ({ key: `project:${p.id}`, name: p.name, group: 'Projects' }))
      ]
      setFilms(list)
      if (list.length) setFilmId((v) => v || list[0].key)
    })()
    window.ivstudio.renderQueue.state().then(setQ, () => {})
    const off = window.ivstudio.renderQueue.onState(setQ)
    return off
  }, [])
  const saved = filmId === 'saved'
  const upscaling = mode === 'upscale'
  const museMode = mode === 'muse'
  const [preparedPick, setPreparedPick] = useState('')
  const savedKeysOf = (list) => {
    const keys = []
    for (const f of list || []) for (const sc of f.scenes) {
      if (sc.sceneWorkflow?.saved) keys.push(museKey(f.filmId, sc.sceneId))
      for (const sh of sc.shots) if (sh.saved) keys.push(museKey(f.filmId, sc.sceneId, sh.shotId))
    }
    return keys
  }
  const loadMuseCatalog = () =>
    window.ivstudio.renderQueue.museCatalog().then((list) => {
      setMuseFilms(list)
      setMusePicked((prev) => {
        const valid = savedKeysOf(list)
        return new Set(prev.size ? [...prev].filter((k) => valid.includes(k)) : valid)
      })
    }, (err) => notify(err.message))
  useEffect(() => {
    if (museMode) loadMuseCatalog()
  }, [museMode])
  useEffect(() => {
    const off = window.ivstudio.renderQueue.onPreflight((p) => {
      setPreflight(p)
      if (p.state === 'done' || p.state === 'error') setPreparing(false)
    })
    return off
  }, [])
  useEffect(() => {
    if (!q?.running) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [q?.running])
  useEffect(() => {
    if (!filmId || museMode) return
    const [filmKind, filmKey] = filmId.split(':')
    const [kind, id] = upscaling ? ['upscale', saved ? '' : filmKey] : saved ? ['saved', ''] : [filmKind, filmKey]
    window.ivstudio.renderQueue.pending(kind, id, mode, speed, retakes).then((p) => {
      setPending(p)
      setPicked(new Set(p.items.filter((i) => i.queueable).map((i) => i.shotId))) // every renderable shot picked by default
      setTakePicks({}) // a new source or mode: the take picks start over from the ranking's best
    }, () => setPending(null))
  }, [filmId, mode, speed, retakes, saved, upscaling, museMode])
  const running = !!q?.running
  const prepared = !!q?.prepared
  const items = pending?.items || []
  // the shots grouped by scene, in story order, for the picker
  const groups = []
  for (const i of items) {
    const key = `${i.seqTitle} — ${i.sceneTitle}`
    if (!groups.length || groups[groups.length - 1].key !== key) groups.push({ key, shots: [] })
    groups[groups.length - 1].shots.push(i)
  }
  // skip-filmed (saved queue): shots that already have takes sit out
  const pickable = (i) => i.queueable && !(skipFilmed && saved && !upscaling && i.hasTakes)
  const chosen = items.filter((i) => pickable(i) && picked.has(i.shotId))
  const e = SPEEDS[speed].estimate
  const hunts = chosen.filter((i) => !i.hasTakes).length
  const finishes = mode === 'final' && !upscaling ? chosen.length : 0
  // an upscale is one enhance job a shot: SeedVR2 minutes, DLSS seconds, faces about five minutes (rough)
  const estSeconds = upscaling ? chosen.length * (up.engine === 'dlss' ? 20 : up.engine === 'faces' ? 300 : 240) : hunts * e.hunt + finishes * e.finish
  const allSavedKeys = savedKeysOf(museFilms)
  const museChosen = allSavedKeys.filter((k) => musePicked.has(k))
  const musePickSignature = [...museChosen].sort().join('|')
  const museSelectionDirty = preparedPick !== musePickSignature
  const findMuseEntry = (k) => {
    const [filmId, sceneId, shotKey] = k.split(':')
    const film = (museFilms || []).find((f) => f.filmId === filmId)
    const scene = film?.scenes.find((sc) => sc.sceneId === sceneId)
    const wf = shotKey === 'scene' ? scene?.sceneWorkflow : scene?.shots.find((sh) => sh.shotId === shotKey)
    return wf?.saved ? { filmId, sceneId, shotId: shotKey === 'scene' ? null : shotKey, ...wf } : null
  }
  const museChosenEntries = museChosen.map(findMuseEntry).filter(Boolean)
  const museCuts = museChosenEntries.reduce((s, w) => s + Math.max(1, Number(w.cuts) || 1), 0)
  const museVideoSeconds = museChosenEntries.reduce((s, w) => s + (Number(w.seconds) || 0), 0)
  const museEstSeconds = museCuts * e.hunt
  const toggleMuse = (key) => setMusePicked((s) => (s.has(key) ? new Set([...s].filter((x) => x !== key)) : new Set([...s, key])))
  const runSeconds = museMode ? (running || prepared ? q?.total ? Math.max(60, q.total * e.hunt) : 0 : museEstSeconds) : prepared ? q.total * e.hunt : estSeconds
  const toggle = (shotId) => setPicked((s) => (s.has(shotId) ? new Set([...s].filter((x) => x !== shotId)) : new Set([...s, shotId])))
  const toggleGroup = (g) =>
    setPicked((s) => {
      const next = new Set(s)
      const able = g.shots.filter((i) => i.queueable)
      const all = able.every((i) => next.has(i.shotId))
      for (const i of able) (all ? next.delete(i.shotId) : next.add(i.shotId))
      return next
    })
  // the right-hand note of a shot row: why it can't join, or what it costs
  const noteOf = (i) => {
    if (pickable(i)) {
      if (upscaling) return `take ${takePicks[i.shotId] ?? i.take} · ${i.seconds}s`
      if (saved) return `${i.seconds}s · as saved`
      if (!i.hasTakes) return `${i.seconds}s`
      return mode === 'final' && !retakes ? 'has takes — finishes only' : 'retake — new takes'
    }
    if (i.queueable && skipFilmed && saved && !upscaling && i.hasTakes) return 'has takes — skipped'
    if (upscaling) return 'no takes yet'
    if (saved) return 'no prompt'
    if (i.status === 'cut') return 'cut'
    if (!i.hasPrompt) return 'no prompt'
    if (i.status === 'finished') return 'finished'
    if (i.hasTakes && mode === 'previz') return 'has takes'
    return i.status
  }
  const pct = q?.total ? Math.round(((q.done + q.failed) / q.total) * 100) : 0
  const current = q?.items.find((i) => itemKey(i) === q.current)
  const stepPct = current?.progress?.max ? Math.round((current.progress.value / current.progress.max) * 100) : null
  async function start() {
    try {
      const [filmKind, filmKey] = filmId.split(':')
      const [kind, id] = upscaling ? ['upscale', saved ? null : filmKey] : saved ? ['saved', null] : [filmKind, filmKey]
      await window.ivstudio.renderQueue.start({
        kind,
        id,
        mode: upscaling ? 'previz' : mode,
        retakes,
        shotIds: [...picked].filter((shotId) => chosen.some((i) => i.shotId === shotId)),
        takes,
        speed,
        ...(upscaling ? { enhance: up, takePicks, parallel } : {}),
        ...(saved && !upscaling ? { chain, parallel: chain ? 1 : parallel } : {})
      })
      notify(upscaling ? 'The upscale queue is running. Leave the app open; it upscales one shot after another.' : 'The queue is running. Leave the app open; it renders one shot after another.', 'info')
    } catch (err) {
      notify(err.message)
    }
  }
  async function startPreparedQueue() {
    try {
      await window.ivstudio.renderQueue.startPrepared()
      notify('The Director queue is running on RunPod. It shuts the GPU down when it ends.', 'info')
    } catch (err) {
      notify(err.message)
    }
  }
  async function prepareAndCheckMuse() {
    setPreparing(true)
    setPreflight({ state: 'waking', detail: 'Starting RunPod…' })
    try {
      const selections = museChosenEntries.map((w) => ({ filmId: w.filmId, sceneId: w.sceneId, shotId: w.shotId }))
      await window.ivstudio.renderQueue.prepareMuseSelection(selections)
      setPreparedPick(musePickSignature)
      await window.ivstudio.renderQueue.preflightMuse()
    } catch (err) {
      setPreparing(false)
      notify(err.message)
    }
  }
  async function cancel() {
    await window.ivstudio.renderQueue.cancel().catch(() => {})
    notify('Stopping after the current render…', 'info')
  }
  async function retryFailed() {
    try {
      await window.ivstudio.renderQueue.retry()
      notify('Retrying the failed shots.', 'info')
    } catch (err) {
      notify(err.message)
    }
  }
  async function resumeQueue() {
    try {
      await window.ivstudio.renderQueue.resume()
      notify('Resuming the interrupted queue.', 'info')
    } catch (err) {
      notify(err.message)
    }
  }
  // a finished item's results live in the shot's project — open it to watch the takes
  async function openItem(i) {
    try {
      if (i.projectId) return openShot?.(i.projectId)
      if (i.seqId === 'saved') {
        const s = await window.ivstudio.savedShots.get(i.shotId)
        if (s.projectId) return openShot?.(s.projectId)
      }
      notify('That shot has no renders yet.', 'info')
    } catch (err) {
      notify(err.message)
    }
  }
  const film = films.find((f) => f.key === filmId)
  const upLabel = up.engine === 'dlss' ? `DLSS 5 · ${up.scale}×` : up.engine === 'faces' ? `Refine faces · ${up.strength.toFixed(2)}` : `SeedVR2 · ${up.resolution}p`
  const analytics = q?.analytics || null
  const isMuseRun = q?.opts?.kind === 'muse'
  const preflightOk = q?.items?.filter((i) => i.preflight?.ok).length || 0
  const preflightBad = q?.items?.filter((i) => i.preflight && !i.preflight.ok).length || 0
  const preflightDone = prepared && isMuseRun && !museSelectionDirty && preflight?.state === 'done'
  const facts = museMode
    ? [
        ['Mode', 'Muse Director · selected workflows'],
        ['Workflows', prepared && !museSelectionDirty ? `${q.total} prepared` : `${museChosen.length} picked`],
        ['Video length', `${museVideoSeconds || analytics?.videoSecondsTotal || 0}s across ${museCuts || '—'} CUTs`],
        ['Preflight', preflight?.state === 'waking' || preflight?.state === 'checking' ? 'Checking on RunPod…' : preflightDone ? `${preflightOk} ready${preflightBad ? ` · ${preflightBad} need fixing` : ''}` : 'Checks models, LoRAs & media first'],
        ['About', running && analytics?.avgMs ? `ETA ${fmtClock(analytics.etaMs)}` : fmtDur(runSeconds)],
        ...(remote && !gpu?.hosted && gpu?.perHour
          ? [['GPU cost', running && analytics ? `$${((analytics.elapsedMs / 3600e3) * gpu.perHour).toFixed(2)} so far` : `~$${((runSeconds / 3600) * gpu.perHour).toFixed(2)} est.`]]
          : []),
        ['Cloud GPU', gpuUp ? 'on — shuts down when the queue ends' : 'starts during the preflight check']
      ]
    : [
        [saved ? 'Shots' : 'Film', film?.name || 'none yet'],
        ['Mode', prepared ? `Director · ${q.opts.scope === 'scene' ? 'scene workflows' : q.opts.scope === 'mixed' ? 'mixed workflows' : 'shot workflows'}` : upscaling ? 'Upscale' : mode === 'final' ? 'Final render' : 'Previz render'],
        ['Shots picked', prepared ? String(q.total) : `${chosen.length} of ${items.length}`],
        ...(upscaling ? [['Sharpener', upLabel], ['Final size', up.engine === 'dlss' ? `${up.scale}× the take` : up.engine === 'faces' ? 'the take’s own size' : `${up.resolution}p short side`]] : saved ? [['Setup', chain ? 'Chained — each continues the last' : 'As saved per shot']] : [['Takes', String(takes)], ['Quality', SPEEDS[speed].label]]),
        ['About', fmtDur(runSeconds)],
        ...(remote && !gpu?.hosted && gpu?.perHour ? [['Costs about', `$${((runSeconds / 3600) * gpu.perHour).toFixed(2)}`]] : []),
        ...(remote ? [['Cloud GPU', gpu?.hosted ? 'Comfy Cloud · per run' : gpuUp ? 'on — shuts down when the queue ends' : 'off — start it first']] : [])
      ]
  const action = running
    ? { label: 'Stop the queue', onClick: cancel, disabled: false }
    : museMode
      ? prepared && !museSelectionDirty && preflightDone
        ? preflightBad > 0
          ? { label: `Unpick or fix ${preflightBad} failing workflow${preflightBad === 1 ? '' : 's'}`, onClick: () => { setPreparedPick(''); setPreflight(null) }, disabled: false }
          : { label: `Start ${q.total} Director workflow${q.total === 1 ? '' : 's'} overnight`, onClick: startPreparedQueue, disabled: false }
        : { label: preparing ? (preflight?.state === 'waking' ? 'Starting RunPod…' : 'Checking on RunPod…') : `Check & prepare ${museChosen.length} workflow${museChosen.length === 1 ? '' : 's'}`, onClick: prepareAndCheckMuse, disabled: !museChosen.length || preparing }
      : prepared && !gpuUp
        ? { label: 'Start the cloud GPU first', onClick: startGpu, disabled: starting }
        : prepared
          ? { label: `Start ${q.total} saved Director workflow${q.total === 1 ? '' : 's'}`, onClick: startPreparedQueue, disabled: false }
          : !gpuUp
            ? { label: 'Start the cloud GPU first', onClick: startGpu, disabled: starting }
            : { label: chosen.length ? `${upscaling ? 'Upscale' : 'Render'} ${chosen.length} shot${chosen.length === 1 ? '' : 's'}${upscaling ? '' : ' overnight'}` : 'Pick at least one shot', onClick: start, disabled: !chosen.length }
  return (
    <div className="rqueue-page create-v2 flow-page">
      <Stage effect="cogs" art="queue" title="Render queue" kicker="The shots you pick, all at once">
        <p className="stage-note small">Pick your saved shots or a film’s, and the queue renders them one after another — lines said, takes hunted, the storyboard fills in. Leave the app open; a sound tells you as each video lands and when the night is done.{remote ? ' The cloud GPU starts only when you say so, and shuts down when the queue ends.' : ''}</p>
      </Stage>

      <div className="create-layout">
        <div className="create-steps">
          <Step n={1} title="The shots and the mode" sub={museMode ? 'Run saved Muse Director workflows — edited locally or on RunPod — back to back on RunPod, with a full check before the night starts.' : 'Saved shots render with every setting they were saved with; a film’s shots render through its storyboard. Previz hunts takes to judge; final renders to the finished size.'}>
            {!museMode && (
              <label className="previz-character small">
                Shots{' '}
                <select value={filmId} onChange={(e) => setFilmId(e.target.value)} disabled={running}>
                  {[...new Set(films.map((f) => f.group))].map((g) => (
                    <optgroup key={g} label={g}>
                      {films.filter((f) => f.group === g).map((f) => (
                        <option key={f.key} value={f.key}>
                          {f.name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
            )}
            {!museMode && !films.length && <p className="small dim">No saved shots, films or projects yet — save shots in Create, or write a storyboard first (Projects or Features).</p>}
            <Choices label="Mode" options={[...MODES, UPSCALE_MODE, MUSE_MODE]} value={mode} onChange={setMode} />
            {remote && !gpu?.hosted && (
              <div className="rqueue-gpu small">
                <span className={`mono ${gpuUp ? 'pink' : 'dim'}`}>{gpuUp ? 'Cloud GPU: on' : 'Cloud GPU: off'}</span>
                {!gpuUp && !museMode && (
                  <button className="btn btn-small" disabled={starting} onClick={startGpu}>
                    {starting ? 'Starting the GPU… (a cold start can take minutes)' : 'Start the cloud GPU'}
                  </button>
                )}
                <span className="dim">{museMode ? 'The preflight check starts RunPod if it’s off, and the queue shuts it down when it ends.' : 'The GPU starts only when you ask, and shuts down when the queue ends.'}</span>
              </div>
            )}
          </Step>

          {museMode ? (
          <Step n={2} title="Saved Director workflows" sub="Only workflows you’ve saved or edited appear here — nothing is built behind your back. Pick whole scenes, single shots, or a mix across films.">
            <div className="media-actions">
              <button className="link-btn small" onClick={() => setMusePicked(new Set(allSavedKeys))}>
                Pick all edited
              </button>
              <button className="link-btn small" onClick={() => setMusePicked(new Set(allSavedKeys.filter((k) => !findMuseEntry(k)?.hasRender)))}>
                Pick unrendered
              </button>
              <button className="link-btn small" onClick={() => setMusePicked(new Set())}>
                Pick none
              </button>
              <button className="link-btn small" onClick={loadMuseCatalog}>
                Refresh
              </button>
              <span className="small dim">
                {museChosen.length} of {allSavedKeys.length} saved workflows picked · {museVideoSeconds}s of video
              </span>
            </div>
            <div className="rqueue-pick">
              {(museFilms || []).map((f) => {
                const filmKeys = f.scenes.flatMap((sc) => [
                  ...(sc.sceneWorkflow?.saved ? [museKey(f.filmId, sc.sceneId)] : []),
                  ...sc.shots.filter((sh) => sh.saved).map((sh) => museKey(f.filmId, sc.sceneId, sh.shotId))
                ])
                if (!filmKeys.length) return null
                const all = filmKeys.every((k) => musePicked.has(k))
                return (
                  <div key={f.filmId} className="rqueue-scene">
                    <label className="rqueue-scene-head small">
                      <input type="checkbox" checked={all} onChange={() => setMusePicked((s) => { const next = new Set(s); for (const k of filmKeys) (all ? next.delete(k) : next.add(k)); return next })} />
                      <span className="mono">{f.filmName}</span>
                      <span className="dim">{filmKeys.filter((k) => musePicked.has(k)).length}/{filmKeys.length} picked</span>
                    </label>
                    {f.scenes.map((sc) => {
                      const rows = [
                        ...(sc.sceneWorkflow?.saved ? [{ key: museKey(f.filmId, sc.sceneId), scope: 'Scene', title: sc.title, wf: sc.sceneWorkflow }] : []),
                        ...sc.shots.filter((sh) => sh.saved).map((sh) => ({ key: museKey(f.filmId, sc.sceneId, sh.shotId), scope: 'Shot', title: sh.title, wf: sh }))
                      ]
                      if (!rows.length) return null
                      return rows.map((r) => (
                        <div key={r.key} className="rqueue-shot small">
                          <label className="rqueue-shot-pick">
                            <input type="checkbox" checked={musePicked.has(r.key)} onChange={() => toggleMuse(r.key)} />
                            <span className={`mono small rqueue-scope ${r.scope.toLowerCase()}`}>{r.scope}</span>
                            <span>
                              {r.title}
                              <span className="dim rqueue-note"> · rev {r.wf.revision} · {r.wf.seconds}s{r.scope === 'Scene' ? ` · ${r.wf.cuts} CUTs` : ''}{r.wf.hasRender ? ' · rendered before' : ''}</span>
                            </span>
                          </label>
                          {!!r.wf.issues?.length && <span className="rqueue-issue small">{r.wf.issues[0]}</span>}
                        </div>
                      ))
                    })}
                  </div>
                )
              })}
              {museFilms && !allSavedKeys.length && (
                <p className="small dim">No saved Director workflows yet — open a scene or shot in <button className="link-btn small" onClick={() => window.dispatchEvent(new CustomEvent('iv:go', { detail: { page: 'local-comfy', section: 'video' } }))}>Local ComfyUI</button> and edit it first.</p>
              )}
              {!museFilms && <p className="small dim">Loading saved Director workflows…</p>}
            </div>
          </Step>
          ) : (
          <Step n={2} title="The shots" sub={upscaling ? (saved ? 'Your saved shots that have takes. The best take of each shot’s latest run is upscaled; a shot without takes can’t join.' : 'The film’s shots that have takes. The picked take of each is upscaled; a shot without takes can’t join.') : saved ? 'Your saved shots, with everything they were saved with. Picked to start; a shot without a prompt can’t join.' : 'Every scene and every shot, in story order. Renderable shots are picked to start; the rest show why they can’t join.'}>
            <div className="media-actions">
              <button className="link-btn small" onClick={() => setPicked(new Set(items.filter((i) => pickable(i)).map((i) => i.shotId)))}>
                Pick all
              </button>
              <button className="link-btn small" onClick={() => setPicked(new Set())}>
                Pick none
              </button>
              <span className="small dim">
                {chosen.length} of {items.filter((i) => pickable(i)).length} renderable picked · {items.length} shots in all
              </span>
            </div>
            <div className="rqueue-pick">
              {groups.map((g) => {
                const able = g.shots.filter((i) => pickable(i))
                const all = able.length > 0 && able.every((i) => picked.has(i.shotId))
                return (
                  <div key={g.key} className="rqueue-scene">
                    <label className="rqueue-scene-head small">
                      <input type="checkbox" checked={all} disabled={!able.length} onChange={() => toggleGroup(g)} />
                      <span className="mono">{g.key}</span>
                      <span className="dim">
                        {able.filter((i) => picked.has(i.shotId)).length}/{able.length} picked · {g.shots.length} shots
                      </span>
                    </label>
                    {g.shots.map((i) => (
                      <div key={i.shotId} className={`rqueue-shot small ${pickable(i) ? '' : 'off'}`}>
                        <label className="rqueue-shot-pick">
                          <input type="checkbox" checked={pickable(i) && picked.has(i.shotId)} disabled={!pickable(i)} onChange={() => toggle(i.shotId)} />
                          <span>
                            {i.title}
                            {i.note && <span className="dim rqueue-note"> — {i.note}</span>}
                          </span>
                        </label>
                        {/* the director's pick: which take of the shot's latest run gets upscaled */}
                        {upscaling && i.queueable && (
                          <span className="rqueue-takes">
                            {i.takes.map((t) => (
                              <button
                                key={t}
                                className={`take-chip mono small ${(takePicks[i.shotId] ?? i.take) === t ? 'on' : ''}`}
                                title={`Upscale take ${t}${i.bestTake === t ? ' (the ranking’s best)' : ''}`}
                                onClick={() => setTakePicks((p) => ({ ...p, [i.shotId]: t }))}
                              >
                                {i.bestTake === t ? '★' : ''}{t}
                              </button>
                            ))}
                          </span>
                        )}
                        <span className="dim">{noteOf(i)}</span>
                      </div>
                    ))}
                  </div>
                )
              })}
              {pending && !items.length && <p className="small dim">{upscaling ? 'No shots with takes yet — render them first (Previz or Final mode), then upscale them here.' : saved ? 'No saved shots yet — set shots up in Create and Save shot them, then pick them here.' : 'This film has no shots yet — write its storyboard first.'}</p>}
            </div>
          </Step>
          )}

          {museMode ? (
            <Step n={3} title="Preflight & overnight run" sub="One click checks everything on RunPod before a single frame renders, so no dialog stops the queue while you sleep.">
              <ul className="rqueue-preflight-list small">
                <li>Starts RunPod if it’s off (billed from boot; shuts down automatically when the queue ends).</li>
                <li>Uploads your latest local edits, reference pictures/videos/voice lines and cast LoRAs.</li>
                <li>Checks every model the workflows need and asks once if anything new must be downloaded.</li>
                <li>Flags any broken workflow up front so you can unpick or fix it first.</li>
              </ul>
              {preparing && <p className="notice small mono">{preflight?.state === 'waking' ? preflight.detail : `Checking: ${preflight?.title || 'workflow…'}`}</p>}
              {preflight?.state === 'error' && <p className="notice error small">{preflight.detail}</p>}
              {preflightDone && (
                <p className={`notice small ${preflightBad ? 'error' : 'success'}`}>
                  {preflightOk} of {q.total} workflows ready on RunPod{preflightBad ? ` · ${preflightBad} failed the check — open them below to see why, then unpick or fix them.` : ' — ready to start overnight.'}
                </p>
              )}
              <label className="rqueue-check small">
                <input type="checkbox" checked={sound} onChange={(e) => setSoundSaved(e.target.checked)} /> Play sounds — a tick per finished video, a low note when one fails, a chime when the queue is done
              </label>
            </Step>
          ) : upscaling ? (
            <Step n={3} title="The sharpener — one setup for every shot" sub="Every picked shot’s take is upscaled with these same settings. The sound toggle is the app’s, as on every queue.">
              <div className="row">
                <span className="row-label">Sharpener</span>
                <div className="enhancer-pick">
                  <div className="segmented">
                    <button className={up.engine === 'seedvr2' ? 'on' : ''} onClick={() => setU({ engine: 'seedvr2' })}>
                      SeedVR2
                    </button>
                    {!ownCloud && (
                      <button className={up.engine === 'dlss' ? 'on' : ''} onClick={() => setU({ engine: 'dlss' })}>
                        DLSS 5
                      </button>
                    )}
                    {!remote && (
                      <button className={up.engine === 'faces' ? 'on' : ''} onClick={() => setU({ engine: 'faces' })}>
                        Refine faces
                      </button>
                    )}
                  </div>
                  <span className="dim small">
                    {up.engine === 'seedvr2'
                      ? 'Restores detail and upscales, keeping faces, motion and sound. The cleanest; a few minutes a shot.'
                      : up.engine === 'dlss'
                        ? 'Upscales fast, keeping faces, motion and sound. Adds some skin texture; less strength stays closer to the take.'
                        : 'Redraws small or blurry faces with H3 against the shot’s character, and stitches them back. Keeps the take’s size.'}
                  </span>
                </div>
              </div>
              {up.engine === 'faces' && (
                <div className="row">
                  <span className="row-label">Face strength</span>
                  <div className="enhancer-pick">
                    <div className="strength-slider">
                      <input type="range" min={0.2} max={0.6} step={0.05} value={up.strength} aria-label="Face strength" onChange={(e) => setU({ strength: Number(e.target.value) })} />
                      <span className="mono strength-value">{up.strength.toFixed(2)}</span>
                    </div>
                    <span className="dim small">{up.strength > 0.45 ? 'Stronger: closer to the character, but the expression can change.' : 'Keeps the expression; sharpens a small or blurry face toward the character.'}</span>
                  </div>
                </div>
              )}
              {up.engine === 'seedvr2' ? (
                <>
                  <div className="row">
                    <span className="row-label">Final size</span>
                    <div className="segmented">
                      {[1080, 1440, 2160].map((r) => (
                        <button key={r} className={up.resolution === r ? 'on' : ''} onClick={() => setU({ resolution: r })}>
                          {r}p
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="row">
                    <span className="row-label">Added detail</span>
                    <div className="enhancer-pick">
                      <div className="strength-slider">
                        <input type="range" min={0} max={0.5} step={0.05} value={up.detail} aria-label="Added detail" onChange={(e) => setU({ detail: Number(e.target.value) })} />
                        <span className="mono strength-value">{up.detail.toFixed(2)}</span>
                      </div>
                      <span className="dim small">{up.detail === 0 ? 'Restores what is there, faithfully.' : up.detail < 0.2 ? 'Lets it redraw a little more.' : 'Lets it redraw more: smoother skin, but faces can change.'}</span>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="row">
                    <span className="row-label">Final size</span>
                    <div className="segmented">
                      {[1, 2].map((s) => (
                        <button key={s} className={up.scale === s ? 'on' : ''} onClick={() => setU({ scale: s })}>
                          {s}×
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="row">
                    <span className="row-label">Strength</span>
                    <div className="enhancer-pick">
                      <div className="strength-slider">
                        <input type="range" min={0} max={2} step={0.1} value={up.strength} aria-label="DLSS strength" onChange={(e) => setU({ strength: Number(e.target.value) })} />
                        <span className="mono strength-value">{up.strength.toFixed(1)}</span>
                      </div>
                      <span className="dim small">{up.strength < 0.5 ? 'Gentle: closest to the take, little added texture.' : up.strength > 1.2 ? 'Strong: more contrast and skin texture; it can look gritty.' : 'Balanced: the tested setting is 0.8.'}</span>
                    </div>
                  </div>
                  <div className="row">
                    <span className="row-label">Style</span>
                    <div className="segmented">
                      {DLSS_STYLES.map((s) => (
                        <button key={s} className={up.style === s ? 'on' : ''} onClick={() => setU({ style: s })}>
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}
              <div className="row">
                <span className="row-label">At once</span>
                <div className="enhancer-pick">
                  <div className="segmented">
                    {[1, 2, 3].map((p) => (
                      <button key={p} className={parallel === p ? 'on' : ''} onClick={() => setParallel(p)}>
                        {p}
                      </button>
                    ))}
                  </div>
                  <span className="dim small">How many shots upscale in parallel. 1 is the safe night; 2–3 for a big cloud GPU.</span>
                </div>
              </div>
              <label className="rqueue-check small">
                <input type="checkbox" checked={sound} onChange={(e) => setSoundSaved(e.target.checked)} /> Play sounds — a tick per finished video, a low note when one fails, a chime when the queue is done
              </label>
            </Step>
          ) : saved ? (
            <Step n={3} title="How they run" sub="Each saved shot renders with its own takes, size, quality and enhancer toggle — exactly as you saved it.">
              <label className="rqueue-check small">
                <input type="checkbox" checked={skipFilmed} onChange={(e) => setSkipFilmed(e.target.checked)} /> Skip shots that already have takes — only the unrendered ones run
              </label>
              <label className="rqueue-check small">
                <input type="checkbox" checked={chain} onChange={(e) => setChain(e.target.checked)} /> Chain the shots — each one continues the previous shot’s take (in the order above)
              </label>
              {!chain && (
                <div className="row">
                  <span className="row-label">At once</span>
                  <div className="enhancer-pick">
                    <div className="segmented">
                      {[1, 2, 3].map((p) => (
                        <button key={p} className={parallel === p ? 'on' : ''} onClick={() => setParallel(p)}>
                          {p}
                        </button>
                      ))}
                    </div>
                    <span className="dim small">How many shots render in parallel. 1 is the safe night; 2–3 for a big cloud GPU.</span>
                  </div>
                </div>
              )}
              <label className="rqueue-check small">
                <input type="checkbox" checked={sound} onChange={(e) => setSoundSaved(e.target.checked)} /> Play sounds — a tick per finished video, a low note when one fails, a chime when the queue is done
              </label>
            </Step>
          ) : (
          <Step n={3} title="Takes and quality" sub="Takes are hunted per new shot; quality is the film's speed preset, saved on its sequences.">
            <Choices label="Takes" options={TAKES} value={takes} onChange={setTakes} />
            <Choices label="Quality" options={QUALITIES} value={speed} onChange={setSpeed} className="flow-four" />
            <label className="rqueue-check small">
              <input type="checkbox" checked={retakes} onChange={(e) => setRetakes(e.target.checked)} /> Retakes — hunt new takes even for shots that have them, finished ones too
            </label>
            <label className="rqueue-check small">
              <input type="checkbox" checked={sound} onChange={(e) => setSoundSaved(e.target.checked)} /> Play sounds — a tick per finished video, a chime when the queue is done, the GPU ready
            </label>
          </Step>
          )}

          {(running || q?.total > 0) && (
            <Step n={4} title={prepared ? 'Queue dashboard — ready to start' : running ? 'Queue dashboard — running' : 'Queue dashboard — last run'} sub={running ? 'Live progress, timings and GPU spend. Leave Techlit Studio open; Stop lands after the current render.' : prepared ? 'Review the preflight results below, then start the queue.' : 'Summary and per-workflow analytics from the last run.'}>
              {q?.persistenceError && <p className="notice" role="alert">{q.persistenceError} Keep the app open and check the data folder’s free space and permissions before relying on Resume.</p>}
              {q?.interrupted && !running && (
                <div className="rqueue-resume small">
                  <span>The app closed while this queue was running. The renders on ComfyUI kept going; resume to collect them and run what’s left.</span>
                  <button className="btn btn-small btn-primary" disabled={!gpuUp} title={gpuUp ? '' : 'Start the cloud GPU first'} onClick={resumeQueue}>
                    Resume the queue
                  </button>
                </div>
              )}
              <div className="rqueue-stats">
                <div className="rqueue-stat"><span className="mono small dim">Progress</span><strong>{q.done + q.failed} / {q.total}</strong><span className="small dim">{pct}%</span></div>
                <div className="rqueue-stat"><span className="mono small dim">Finished</span><strong>{q.done}</strong><span className="small dim">{analytics?.videoSecondsDone || 0}s video</span></div>
                <div className="rqueue-stat"><span className="mono small dim">Failed</span><strong className={q.failed ? 'rqueue-bad' : ''}>{q.failed}</strong><span className="small dim">{analytics?.cancelled ? `${analytics.cancelled} cancelled` : 'skipped ahead'}</span></div>
                <div className="rqueue-stat"><span className="mono small dim">Remaining</span><strong>{analytics?.remaining ?? q.total - q.done - q.failed}</strong><span className="small dim">{analytics?.perHour ? `${analytics.perHour}/hr` : 'queued'}</span></div>
                <div className="rqueue-stat"><span className="mono small dim">Elapsed</span><strong className="mono">{fmtClock(analytics?.elapsedMs)}</strong><span className="small dim">wall time</span></div>
                <div className="rqueue-stat"><span className="mono small dim">Avg / workflow</span><strong className="mono">{analytics?.avgMs ? fmtClock(analytics.avgMs) : '—'}</strong><span className="small dim">measured</span></div>
                <div className="rqueue-stat"><span className="mono small dim">ETA</span><strong className="mono">{running ? `${analytics?.avgMs ? '' : '~'}${fmtClock(analytics?.etaMs)}` : '—'}</strong><span className="small dim">{analytics?.avgMs ? 'from actual pace' : 'rough estimate'}</span></div>
                <div className="rqueue-stat"><span className="mono small dim">GPU cost</span><strong className="mono">{gpu?.perHour && analytics?.elapsedMs ? `$${((analytics.elapsedMs / 3600e3) * gpu.perHour).toFixed(2)}` : '—'}</strong><span className="small dim">{gpu?.perHour ? `$${gpu.perHour}/h` : 'local / per run'}</span></div>
              </div>
              <div className="rqueue-overall">
                <div className="rqueue-bar big">
                  <span style={{ width: `${pct}%` }} />
                </div>
                <span className="mono small">
                  {q.done + q.failed} / {q.total} · {pct}%{q.failed ? ` · ${q.failed} failed` : ''}
                </span>
                {!running && q.failed > 0 && !q.interrupted && (
                  <button className="btn btn-small" onClick={retryFailed}>
                    Retry the {q.failed} failed
                  </button>
                )}
              </div>
              {current && (
                <div className="rqueue-now">
                  <div className="rqueue-now-head small">
                    <strong>Now: {current.title}</strong>
                    <span className="dim"> · {current.seqTitle}</span>
                    <span className="mono dim"> · {fmtClock(current.startedAt ? now - Date.parse(current.startedAt) : 0)}</span>
                    <span className="mono pink">
                      {current.status === 'finishing' ? 'finishing' : current.status === 'upscaling' ? 'upscaling' : stepPct != null ? `step ${current.progress.value}/${current.progress.max} (${stepPct}%)` : 'starting…'}
                    </span>
                  </div>
                  <div className="rqueue-bar">
                    <span style={{ width: `${stepPct ?? 100}%` }} className={stepPct == null ? 'rqueue-indet' : ''} />
                  </div>
                  {current.lastProgressAt && <span className="small dim">Last step update {Math.max(0, Math.round((now - Date.parse(current.lastProgressAt)) / 1000))}s ago</span>}
                </div>
              )}
              {isMuseRun && (
                <div className="rqueue-films">
                  {[...new Set(q.items.map((i) => i.seqTitle))].map((name) => {
                    const list = q.items.filter((i) => i.seqTitle === name)
                    const done = list.filter((i) => i.status === 'done').length
                    const failed = list.filter((i) => i.status === 'error').length
                    return (
                      <div key={name} className="rqueue-film-row small">
                        <span>{name}</span>
                        <div className="rqueue-bar"><span style={{ width: `${Math.round(((done + failed) / list.length) * 100)}%` }} /></div>
                        <span className="mono dim">{done}/{list.length}{failed ? ` · ${failed} failed` : ''}</span>
                      </div>
                    )
                  })}
                </div>
              )}
              <div className="rqueue-items">
                {q.items.map((i) => {
                  const itemElapsed = i.status === 'done' || i.status === 'error' ? i.durationMs : IN_FLIGHT_STATUSES.includes(i.status) && i.startedAt ? now - Date.parse(i.startedAt) : null
                  return (
                    <div key={itemKey(i)} className={`rqueue-item ${i.status}`}>
                      <span className="rqueue-item-name small">
                        {i.workflowScope && <span className={`mono rqueue-scope ${i.workflowScope}`}>{i.workflowScope}</span>}
                        {i.title} <span className="dim">· {i.seqTitle}</span>
                        {i.workflowRevision ? <span className="dim"> · rev {i.workflowRevision}</span> : null}
                        {i.note && <span className="dim rqueue-note"> — {i.note}</span>}
                        {i.preflight && !i.preflight.ok && <span className="rqueue-issue"> — preflight: {i.preflight.issues.join(' ')}</span>}
                      </span>
                      {itemElapsed != null && <span className="mono small dim">{fmtClock(itemElapsed)}</span>}
                      <span className={`mono small rqueue-status ${i.status}`}>{i.status === 'error' ? `failed: ${i.error}` : i.status}</span>
                      {i.status === 'done' && (
                        <button className="link-btn mono small" onClick={() => openItem(i)}>
                          Open
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            </Step>
          )}
        </div>

        <Summary label="Overnight queue" kind={museMode ? 'Muse Director' : film?.name} frame={<SummaryFrame aspect="16:9" tag={museMode ? `${museChosen.length} workflows` : `${chosen.length} shots`} />} facts={facts} action={action} />
      </div>
      <SummaryDock facts={facts} action={action} />
    </div>
  )
}
