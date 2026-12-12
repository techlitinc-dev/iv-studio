import { useEffect, useState } from 'react'
import Stage from './Stage'
import { ask } from './Confirm'

const STATE_LABEL = {
  missing: 'Not installed',
  installing: 'Installing…',
  starting: 'Starting…',
  installed: 'Installed (stopped)',
  ready: 'Running',
  error: 'Needs attention'
}

export default function LocalComfy({ notify, openMuseLocal }) {
  const api = window.ivstudio.designComfy
  const [st, setSt] = useState(null)
  const [progress, setProgress] = useState(null)
  const [busy, setBusy] = useState('')
  const [port, setPort] = useState('')
  const [films, setFilms] = useState([])
  const [filmId, setFilmId] = useState('')
  const [film, setFilm] = useState(null)
  const [sceneId, setSceneId] = useState('')
  const [shotId, setShotId] = useState('')

  const refresh = () => api.status().then(setSt, (err) => notify(err.message))
  useEffect(() => {
    let live = true
    api.status().then((s) => {
      if (!live) return
      setSt(s)
      setPort(s.config?.port || '')
    }, (err) => notify(err.message))
    const off = api.onProgress((p) => {
      setProgress(p)
      if (p.state === 'ready' || p.state === 'installed' || p.state === 'error') refresh()
    })
    window.ivstudio.productions.list().then((list) => {
      if (!live) return
      setFilms(list)
      if (list[0]) setFilmId((id) => id || list[0].id)
    }, () => {})
    return () => {
      live = false
      off?.()
    }
  }, [])

  useEffect(() => {
    if (!filmId) return setFilm(null)
    window.ivstudio.productions.get(filmId).then((f) => {
      setFilm(f)
      const sc = f.scenes?.[0]
      setSceneId(sc?.id || '')
      setShotId(sc?.shots?.[0]?.id || '')
    }, (err) => notify(err.message))
  }, [filmId])

  if (!api) return null
  const state = progress?.state === 'installing' || progress?.state === 'starting' ? progress.state : st?.state || 'missing'
  const working = !!busy || state === 'installing' || state === 'starting'
  const cfg = st?.config || { port: null, mirrorModels: true }
  const scene = film?.scenes?.find((sc) => sc.id === sceneId)
  const detail = progress?.detail || ''

  const run = async (label, fn) => {
    setBusy(label)
    try {
      await fn()
      await refresh()
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy('')
    }
  }

  const install = (force = false) =>
    run(force ? 'repair' : 'install', async () => {
      if (force && !(await ask({ title: 'Reinstall the local ComfyUI?', message: 'ComfyUI and its node packs in the local editor folder are replaced with a fresh copy matching RunPod. Your Muse Director workflows, settings and Python environment stay.', confirm: 'Reinstall' }))) return
      await api.install({ force })
      notify(force ? 'The local ComfyUI was reinstalled.' : 'The local ComfyUI is installed.', 'ok')
    })

  const saveConfig = (patch) =>
    run('config', async () => {
      const next = await api.configure(patch)
      setSt(next)
      setPort(next.config?.port || '')
      notify('Local ComfyUI settings saved.', 'ok')
    })

  const syncModels = () =>
    run('sync', async () => {
      const r = await api.syncModels()
      notify(r.enabled ? `Model list matches RunPod (${r.mirrored} files${r.created ? `, ${r.created} added` : ''}${r.removed ? `, ${r.removed} removed` : ''}).` : 'Model mirroring is off.', 'info')
    })

  return (
    <div className="local-comfy flow-page">
      <Stage art="workflows" title="Local ComfyUI">
        <div className="stage-panel stage-quick">
          <span className={`local-comfy-pill mono ${state === 'ready' ? 'on' : ''}`}>{STATE_LABEL[state] || state}</span>
          {state === 'missing' && <button className="btn btn-primary" disabled={working} onClick={() => install(false)}>{busy === 'install' ? 'Installing…' : 'Install local ComfyUI'}</button>}
          {state === 'installed' && <button className="btn btn-primary" disabled={working} onClick={() => run('start', () => api.start())}>{busy === 'start' ? 'Starting…' : 'Start & open canvas'}</button>}
          {state === 'ready' && (
            <>
              <button className="btn btn-primary" disabled={working} onClick={() => run('open', () => api.open())}>Open canvas ↗</button>
              <button className="btn" disabled={working} onClick={() => run('stop', () => api.stop())}>Stop</button>
            </>
          )}
        </div>
      </Stage>
      <p className="lede">
        A RunPod clone on this PC, just for editing workflows.
        <span className="lede-small dim">Same ComfyUI version, same node packs and the same model list as your RunPod pod — CPU only, no GPU billing. Edit a Muse Director workflow here and it is saved on this PC and reused on RunPod.</span>
      </p>

      <section className="group">
        <div className="group-head">
          <h2>Installation</h2>
          <div className="local-comfy-actions">
            {st?.stale && <button className="btn btn-small" disabled={working} onClick={() => install(false)}>Update to match RunPod</button>}
            {state === 'ready' && <button className="btn btn-small" disabled={working} onClick={syncModels}>{busy === 'sync' ? 'Syncing…' : 'Sync models from RunPod'}</button>}
            {state !== 'missing' && <button className="btn btn-small" disabled={working} onClick={() => install(true)}>Repair / reinstall</button>}
            <button className="btn btn-small" onClick={() => api.reveal()}>Open folder</button>
          </div>
        </div>
        <div className="group-body">
          <div className="local-comfy-facts">
            <div><span className="mono small dim">ComfyUI</span><strong>{st?.comfyTag || '—'} <span className="dim">(same as RunPod)</span></strong></div>
            <div><span className="mono small dim">Node packs</span><strong>{st ? `${st.packsInstalled} / ${st.packsTotal}` : '—'}</strong></div>
            <div><span className="mono small dim">Mirrored models</span><strong>{cfg.mirrorModels ? `${st?.modelsMirrored ?? 0} files (0-byte stand-ins)` : 'Off'}</strong></div>
            <div><span className="mono small dim">Address</span><strong className="mono">{st?.url || `http://127.0.0.1:${cfg.port || 8199}`}</strong></div>
          </div>
          <p className="small dim mono local-comfy-path">{st?.dir || ''}</p>
          {working && detail && <p className="notice small mono">{detail}</p>}
          {st?.error && !working && <p className="notice error small">{st.error}</p>}
          {state === 'missing' && <p className="small dim">First setup downloads Python, CPU PyTorch and the node packs (about 1 GB, once). No model weights are downloaded.</p>}
        </div>
      </section>

      <section className="group">
        <div className="group-head"><h2>Configure</h2></div>
        <div className="group-body local-comfy-config">
          <label className="local-comfy-port">
            <span className="mono small dim">Preferred port</span>
            <div className="local-comfy-port-row">
              <input type="number" min="1024" max="65535" placeholder="Auto (8199)" value={port} onChange={(e) => setPort(e.target.value)} />
              <button className="btn btn-small" disabled={working} onClick={() => saveConfig({ port: port || null })}>Save port</button>
            </div>
            <span className="small dim">Takes effect the next time the local ComfyUI starts. Leave empty to pick a free port automatically.</span>
          </label>
          <label className="local-comfy-toggle">
            <input type="checkbox" checked={cfg.mirrorModels} disabled={working} onChange={(e) => saveConfig({ mirrorModels: e.target.checked })} />
            <span>
              <strong>Mirror RunPod’s model list</strong>
              <span className="small dim">Creates empty 0-byte stand-in files for every model on your RunPod volume (read from the local cloud ledger, or live when the pod is already up — never wakes the GPU), plus links to this PC’s LoRAs. Every loader shows the same choices as RunPod with no missing-model warnings and no disk space used. Real model files on this PC are never touched.</span>
            </span>
          </label>
        </div>
      </section>

      <section className="group">
        <div className="group-head">
          <h2>Edit a Muse Director workflow locally</h2>
          <button className="btn btn-small btn-primary" disabled={working || !scene || !openMuseLocal} onClick={() => openMuseLocal({ filmId, sceneId, ...(shotId ? { shotId } : {}) })}>
            Open in Local ComfyUI ↗
          </button>
        </div>
        <div className="group-body">
          {films.length === 0 ? (
            <p className="small dim">No films yet — create one on the Projects or Story Builder page first.</p>
          ) : (
            <div className="local-comfy-picks">
              <label><span className="mono small dim">Film</span><select value={filmId} onChange={(e) => setFilmId(e.target.value)}>{films.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
              <label><span className="mono small dim">Scene</span><select value={sceneId} onChange={(e) => { const sc = film?.scenes?.find((x) => x.id === e.target.value); setSceneId(e.target.value); setShotId('') }}>{(film?.scenes || []).map((sc, i) => <option key={sc.id} value={sc.id}>{i + 1}. {(sc.heading || sc.location || sc.id).slice(0, 50)}</option>)}</select></label>
              <label><span className="mono small dim">Shot (optional)</span><select value={shotId} onChange={(e) => setShotId(e.target.value)}><option value="">Whole scene</option>{(scene?.shots || []).map((sh, i) => <option key={sh.id} value={sh.id}>Shot {i + 1}: {(sh.action || sh.prompt || sh.id).slice(0, 45)}</option>)}</select></label>
            </div>
          )}
          <p className="small dim">
            Changes on the local canvas autosave to this PC every few seconds. When you next open or render that scene or shot on RunPod, Techlit Studio sees the newer local version and uploads it to RunPod automatically — and if you edited on RunPod while the pod was running, opening locally brings those edits back here first.
          </p>
        </div>
      </section>
    </div>
  )
}
