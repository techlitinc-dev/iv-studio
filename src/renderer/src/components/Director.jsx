// Director: pick act → scene → shot, press Direct. Topview 3D Builder's Studio opens in the browser,
// where the scene gets blocked (by you or the Studio's own agent) and a previz video is exported. The
// app watches for that video and attaches it as the shot's guidance automatically — Film it then sends
// it to MiniMax H3 as <Video 1>, exactly like a Blender render. No 3D runs inside this page.
import { useCallback, useEffect, useMemo, useState } from 'react'
import Stage from './Stage'

const D = () => window.ivstudio.director
const P = () => window.ivstudio.productions

export default function DirectorPage({ notify, go }) {
  const [films, setFilms] = useState([])
  const [filmId, setFilmId] = useState('')
  const [production, setProduction] = useState(null)
  const [status, setStatus] = useState(null) // { installed, version, node, sessions }
  const [busy, setBusy] = useState('')
  const [installStep, setInstallStep] = useState('')

  const refreshProduction = useCallback((id) => {
    if (!id) return
    P().get(id).then(setProduction, (err) => notify(err.message))
  }, [notify])

  useEffect(() => {
    P().list().then((list) => {
      setFilms(list)
      if (list[0]) setFilmId((id) => id || list[0].id)
    }, (err) => notify(err.message))
    D().status().then(setStatus, () => setStatus({ installed: false, node: true, sessions: [] }))
    const off = D().onChanged((e) => {
      if (e.kind === 'attached') {
        notify('Previz video attached — it is now the shot’s guidance video, sent to H3 as <Video 1> when you Film it.', 'info')
        refreshProduction(e.filmId)
      }
      if (e.kind === 'install') {
        setInstallStep(e.step === 'done' ? '' : e.step)
        if (e.step === 'done') D().status().then(setStatus, () => {})
      }
      if (e.kind === 'session') D().status().then(setStatus, () => {})
    })
    return () => off()
  }, [])

  // the background install (app setup) flips the page to ready when it lands
  useEffect(() => {
    if (!status || status.installed) return
    const timer = setInterval(() => D().status().then(setStatus, () => {}), 5000)
    return () => clearInterval(timer)
  }, [status?.installed])

  useEffect(() => {
    setProduction(null)
    refreshProduction(filmId)
  }, [filmId])

  const direct = async (sceneId, shotId) => {
    setBusy(shotId)
    try {
      const out = await D().direct(filmId, sceneId, shotId)
      notify(out.built ? `Topview 3D Builder opened with the scene pre-built from the shots — ${out.built.characters} people posed, ${out.built.cameras} shot camera${out.built.cameras === 1 ? '' : 's'} placed. Adjust it, export the previz video, and it attaches to this shot by itself.` : 'Topview 3D Builder opened in your browser. Block the scene, export the previz video — it attaches to this shot by itself.', 'info')
      setStatus(await D().status())
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy('')
    }
  }

  const install = async () => {
    setBusy('install')
    try {
      setStatus(await D().install())
      notify('Topview 3D Builder installed.', 'info')
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy('')
      setInstallStep('')
    }
  }

  const attachManual = async (sceneId, shotId) => {
    const [file] = await window.ivstudio.files.pick('video')
    if (!file) return
    try {
      await D().attach(filmId, shotId, file)
    } catch (err) {
      notify(err.message)
    }
  }

  // The Muse Director bridge: this scene's shots become the CUTs of a Director workflow in cloud ComfyUI,
  // with faces, previz, voice lines and LoRAs already attached — the person queues (and edits) it there.
  // Rebuild regenerates the workflow from the scene's current data; otherwise the saved one (with any canvas
  // edits, which the canvas writes back automatically) is what opens.
  const [museBusy, setMuseBusy] = useState('')
  const [museSaved, setMuseSaved] = useState({}) // sceneId -> a saved workflow exists
  useEffect(() => {
    if (!production) return
    setMuseSaved({})
    for (const sc of production.scenes || []) {
      window.ivstudio.muse.museSaved(filmId, sc.id).then((yes) => yes && setMuseSaved((m) => ({ ...m, [sc.id]: true })), () => {})
    }
  }, [production, filmId])
  const openMuse = async (sceneId, regen = false) => {
    setMuseBusy(sceneId)
    try {
      const out = await window.ivstudio.muse.openMuse(filmId, sceneId, { regen })
      setMuseSaved((m) => ({ ...m, [sceneId]: true }))
      notify(
        out.reused === 'saved'
          ? 'Opened this scene’s saved Director workflow (with your edits) in your cloud ComfyUI.'
          : out.reused === 'built'
            ? `Director workflow rebuilt in your cloud ComfyUI — ${out.shots} shot${out.shots === 1 ? '' : 's'} as CUTs, ${out.characters} character${out.characters === 1 ? '' : 's'}, ${out.videos} previz, ${out.audios} voice line${out.audios === 1 ? '' : 's'}, ${out.loras} LoRA${out.loras === 1 ? '' : 's'} attached.` + (out.notes?.length ? ` Note: ${out.notes.join(' ')}` : '')
            : 'Director workflow opened in your cloud ComfyUI.',
        'info'
      )
    } catch (err) {
      notify(err.message)
    } finally {
      setMuseBusy('')
    }
  }

  const acts = production?.acts || []
  const scenes = production?.scenes || []
  const scenesOf = (actId) => (actId ? scenes.filter((sc) => sc.actId === actId) : scenes.filter((sc) => !sc.actId || !acts.some((a) => a.id === sc.actId)))
  const activeSessions = useMemo(() => new Map((status?.sessions || []).map((s) => [s.shotId, s])), [status])

  const shotRow = (scene, shot, index) => {
    const session = activeSessions.get(shot.id)
    return (
      <div key={shot.id} className="director-shot">
        <div className="director-shot-info">
          <strong>S{index + 1}</strong>
          <span className="small">{shot.action || shot.camera || 'Shot'}</span>
          <span className="small dim">{shot.seconds || 5}s{shot.guidance ? ' · guidance ✓' : ''}</span>
        </div>
        <div className="media-actions">
          <button className="btn btn-small btn-primary" disabled={!!busy || !status?.installed} title="Open this scene in Topview 3D Builder (your browser). The previz video you export there attaches to this shot automatically." onClick={() => direct(scene.id, shot.id)}>
            {busy === shot.id ? 'Opening…' : session ? 'Open studio ↗' : 'Direct'}
          </button>
          <button className="link-btn small" title="Already have a previz video? Attach it as this shot's guidance." onClick={() => attachManual(scene.id, shot.id)}>Attach video…</button>
        </div>
      </div>
    )
  }

  const sceneBlock = (scene) => (
    <div key={scene.id} className="director-scene">
      <div className="director-scene-head">
        <strong>{scene.heading || scene.location || 'Untitled scene'}</strong>
        <span className="small dim">{(scene.shots || []).length} shot{(scene.shots || []).length === 1 ? '' : 's'}</span>
        <span className="scenebuilder-spacer" />
        <button className="btn btn-small" disabled={!!busy || !!museBusy || (!(scene.shots || []).length && !museSaved[scene.id])} title="Open this scene as a Muse Director workflow in your cloud ComfyUI: the shots become the timeline’s CUTs, with cast faces, previz, voice lines and LoRAs attached. You press Queue there — edits save back to the app automatically." onClick={() => openMuse(scene.id)}>
          {museBusy === scene.id ? 'Opening…' : 'Director workflow ↗'}
        </button>
        {museSaved[scene.id] && (
          <button className="link-btn small" disabled={!!busy || !!museBusy} title="Regenerate this scene’s Director workflow from its current shots, faces, previz and LoRAs — overwrites the saved one, including any canvas edits." onClick={() => openMuse(scene.id, true)}>
            Rebuild
          </button>
        )}
      </div>
      {(scene.shots || []).map((shot, i) => shotRow(scene, shot, i))}
      {!(scene.shots || []).length && <p className="small dim">No shots yet — break the scene down in Projects first.</p>}
    </div>
  )

  return (
    <div className="director-page flow-page">
      <Stage effect="burst" art="previz" title="Director" kicker="Block the scene in 3D Builder, render a previz, and it becomes the shot's H3 guidance" back={go && { label: 'Projects', onClick: () => go('projects') }} />

      <div className="director-toolbar">
        <label>Film <select value={filmId} onChange={(e) => setFilmId(e.target.value)}>{films.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
        <span className="scenebuilder-spacer" />
        {status && !status.installed && (
          <span className="director-status">
            <span className="small dim">{installStep || `Topview 3D Builder is being set up${status.node === false ? ' (needs Python 3.11+ and Node.js 20.6+)' : ''}…`}</span>
            {!installStep && <button className="btn btn-small btn-primary" disabled={busy === 'install'} onClick={install}>{busy === 'install' ? 'Installing…' : 'Install now'}</button>}
          </span>
        )}
        {status?.installed && <span className="small dim" title="topview-3d-cli">3D Builder ready{status.version ? ` · ${status.version}` : ''}</span>}
      </div>

      {!films.length && <p className="dim small scenebuilder-empty">No films yet — plan one in Projects first.</p>}
      {production && !scenes.length && <p className="dim small scenebuilder-empty">This film has no scenes yet — plan it in Projects first.</p>}

      <div className="director-tree">
        {acts.map((act, ai) => (
          <div key={act.id} className="director-act">
            <div className="director-act-head mono small dim">ACT {ai + 1}{act.title ? ` · ${act.title}` : ''}</div>
            {scenesOf(act.id).map(sceneBlock)}
          </div>
        ))}
        {scenesOf(null).length > 0 && (
          <div className="director-act">
            {acts.length > 0 && <div className="director-act-head mono small dim">OTHER SCENES</div>}
            {scenesOf(null).map(sceneBlock)}
          </div>
        )}
      </div>

      <p className="small dim director-foot">Direct opens Topview 3D Builder in your browser with this scene's project. Design the scene there (its agent can help), export the previz video — the app notices the new video and attaches it to the shot by itself. Every attached previz is the shot's <span className="mono">{'<Video 1>'}</span> guidance for MiniMax H3.</p>
    </div>
  )
}
