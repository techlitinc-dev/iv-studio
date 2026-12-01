import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import AnimareApp from '../../../../vendor/animare/src/App.jsx'
import animareCss from '../../../../vendor/animare/src/index.css?inline'
import { applyProjectData, captureAnimationPNGs, clearProjectScene, getProjectData } from '../../../../vendor/animare/src/three/scene.js'
import { projectFromText, projectToText } from '../../../../vendor/animare/src/three/projectStore.js'
import { markProjectClean, markProjectCleanIfUnchanged, projectSaveRevision, isProjectDirty } from '../../../../vendor/animare/src/three/projectDirty.js'
import { useStore } from '../../../../vendor/animare/src/store.js'
import { fileUrl } from './edit/model'

const P = () => window.ivstudio.productions
const A = () => window.ivstudio.animator

export default function Animator({ notify, go, filmShotToCreate, initialTarget = null }) {
  const host = useRef(null)
  const root = useRef(null)
  const teardownTimer = useRef(null)
  const targetRef = useRef(null)
  const sessionRef = useRef(null)
  const mounted = useRef(true)
  const [runtimeReady, setRuntimeReady] = useState(false)
  const [films, setFilms] = useState([])
  const [film, setFilm] = useState(null)
  const [target, setTarget] = useState(initialTarget)
  const [meta, setMeta] = useState(null)
  const [busy, setBusy] = useState('loading')
  const [progress, setProgress] = useState(null)

  useEffect(() => {
    mounted.current = true
    clearTimeout(teardownTimer.current)
    if (!root.current) {
      const shadow = host.current.shadowRoot || host.current.attachShadow({ mode: 'open' })
      shadow.replaceChildren()
      const style = document.createElement('style')
      style.textContent = animareCss.replace(':root {', '.animare-root {')
      const mount = document.createElement('div')
      mount.className = 'animare-root'
      mount.style.cssText = 'display:block;width:100%;height:100%;overflow:hidden;background:#15161a'
      shadow.append(style, mount)
      root.current = createRoot(mount)
      root.current.render(<AnimareApp />)
    }
    let second
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => mounted.current && setRuntimeReady(true))
    })
    return () => {
      mounted.current = false
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
      if (sessionRef.current) A().cancelRender(sessionRef.current).catch(() => {})
      if (targetRef.current) {
        const { filmId, shotId } = targetRef.current
        projectToText({ name: `${filmId} ${shotId}`, ...getProjectData() })
          .then((text) => A().save(filmId, shotId, text))
          .catch(() => {})
      }
      const doomed = root.current
      teardownTimer.current = setTimeout(() => {
        if (root.current !== doomed) return
        root.current = null
        doomed?.unmount()
      }, 0)
    }
  }, [])

  useEffect(() => {
    P().list().then(async (list) => {
      setFilms(list)
      if (targetRef.current || target) return
      const first = list[0]
      if (!first) return setBusy('')
      const production = await P().get(first.id)
      const sc = production.scenes.find((s) => s.shots.length)
      if (sc) setTarget({ filmId: first.id, shotId: sc.shots[0].id })
      else setBusy('')
    }).catch((err) => (notify(err.message), setBusy('')))
  }, [])

  useEffect(() => {
    targetRef.current = target
    if (!target || !runtimeReady) return
    let off = false
    setBusy('loading')
    Promise.all([A().load(target.filmId, target.shotId), P().get(target.filmId)])
      .then(async ([info, production]) => {
        if (off) return
        if (info.text) await applyProjectData(projectFromText(info.text))
        else {
          clearProjectScene()
          markProjectClean()
        }
        if (off) return
        const state = useStore.getState()
        state.setCurrentProject({ name: `${info.film.name} · ${info.scene.number}.${info.shot.number}`, handle: null })
        state.setExportAspect(['16:9', '9:16', '1:1', '4:3', '3:4', '3:2', '2:3', '21:9'].includes(info.film.aspect) ? info.film.aspect : '16:9')
        state.setExportImageResolution('720p')
        state.setExportVideoResolution('720p')
        if (!info.text) {
          state.setExportVideoFps(24)
          state.setAnimDuration(info.shot.seconds)
          state.setObjectAnimDuration(info.shot.seconds)
        }
        setFilm(production)
        setMeta(info)
        setBusy('')
      })
      .catch((err) => mounted.current && (notify(err.message), setBusy('')))
    return () => { off = true }
  }, [target, runtimeReady])

  useEffect(() => {
    if (!runtimeReady || !target || busy) return
    const timer = setInterval(() => {
      if (isProjectDirty()) saveCurrent(true).catch(() => {})
    }, 10000)
    return () => clearInterval(timer)
  }, [runtimeReady, target, busy])

  async function saveCurrent(quiet = false) {
    const current = targetRef.current
    if (!current || !runtimeReady) return null
    if (!quiet) setBusy('saving')
    const revision = projectSaveRevision()
    try {
      const name = useStore.getState().currentProject?.name || `${current.filmId} ${current.shotId}`
      const text = await projectToText({ name, ...getProjectData() })
      const saved = await A().save(current.filmId, current.shotId, text)
      markProjectCleanIfUnchanged(revision)
      setMeta((m) => (m ? { ...m, updatedAt: saved.updatedAt, file: saved.file } : m))
      if (!quiet) notify('3D project saved to this shot.', 'info')
      return saved
    } catch (err) {
      notify(err.message)
      throw err
    } finally {
      if (!quiet && mounted.current) setBusy('')
    }
  }

  async function chooseFilm(filmId) {
    if (busy) return
    try {
      await saveCurrent(true)
      const production = await P().get(filmId)
      const sc = production.scenes.find((s) => s.shots.length)
      if (!sc) return notify('That film has no shots to animate.')
      setTarget({ filmId, shotId: sc.shots[0].id })
    } catch {}
  }

  async function chooseShot(shotId) {
    if (busy || shotId === target?.shotId) return
    try {
      await saveCurrent(true)
      setTarget({ filmId: target.filmId, shotId })
    } catch {}
  }

  async function renderPreviz() {
    if (busy || !target) return
    setBusy('render')
    setProgress({ frame: 0, total: 0 })
    let session = null
    try {
      await saveCurrent(true)
      const fps = useStore.getState().exportVideoFps || 24
      session = await A().startRender(target.filmId, target.shotId, { fps })
      sessionRef.current = session.id
      const result = await captureAnimationPNGs(fps, 1, async (blob, frame, total) => {
        const bytes = new Uint8Array(await blob.arrayBuffer())
        await A().frame(session.id, frame, bytes)
        if (mounted.current) setProgress({ frame: frame + 1, total })
      })
      const rendered = await A().finishRender(session.id)
      sessionRef.current = null
      setMeta((m) => ({ ...m, shot: { ...m.shot, guidance: rendered.file } }))
      notify(`Previz rendered: ${result.count} frames. It is attached to the shot and ready for AI video.`, 'info')
    } catch (err) {
      if (session) await A().cancelRender(session.id).catch(() => {})
      sessionRef.current = null
      notify(err.message)
    } finally {
      if (mounted.current) {
        setBusy('')
        setProgress(null)
      }
    }
  }

  async function generateVideo() {
    if (busy || !target || !meta?.shot.guidance) return
    setBusy('generate')
    try {
      await saveCurrent(true)
      const request = await P().createRequest(target.filmId, target.shotId)
      filmShotToCreate(request)
    } catch (err) {
      notify(err.message)
      setBusy('')
    }
  }

  const shots = (film?.scenes || []).flatMap((sc, i) => sc.shots.map((sh, j) => ({ ...sh, scene: i + 1, number: j + 1 })))
  const guidance = meta?.shot.guidance
  return (
    <div className="animator-page">
      <header className="animator-toolbar">
        <button className="btn btn-small" onClick={async () => { try { await saveCurrent(true) } catch {} go('storybuilder') }}>← Story Builder</button>
        <span className="animator-title"><strong>3D Editor</strong><span className="small dim">Animare · shot previz</span></span>
        <label>Film <select value={target?.filmId || ''} onChange={(e) => chooseFilm(e.target.value)} disabled={!!busy}>{films.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
        <label>Shot <select value={target?.shotId || ''} onChange={(e) => chooseShot(e.target.value)} disabled={!!busy || !shots.length}>{shots.map((sh) => <option key={sh.id} value={sh.id}>{sh.scene}.{sh.number} — {sh.action || 'Untitled shot'}</option>)}</select></label>
        <span className="animator-toolbar-spacer" />
        <button className="btn btn-small" disabled={!!busy || !target} onClick={() => saveCurrent()}>{busy === 'saving' ? 'Saving…' : 'Save project'}</button>
        <button className="btn btn-small btn-primary" disabled={!!busy || !target} onClick={renderPreviz}>{busy === 'render' ? 'Rendering previz…' : 'Render & attach previz'}</button>
        <button className="btn btn-small btn-primary" disabled={!!busy || !guidance || !meta?.shot.prompt} title={!meta?.shot.prompt ? 'Write the shot prompt in Story Builder first.' : 'Open Create with this previz as <Video 1> guidance'} onClick={generateVideo}>Generate video</button>
      </header>
      {meta && <div className="animator-shotbar small"><span className="mono">SCENE {meta.scene.number} · SHOT {meta.scene.number}.{meta.shot.number}</span><span>{meta.shot.name}</span><span className="dim">Editable project saves with this shot{meta.updatedAt ? ` · ${new Date(meta.updatedAt).toLocaleString()}` : ''}</span></div>}
      {progress && <div className="animator-progress"><span className="small">Rendering frame {progress.frame} of {progress.total || '…'}</span><div><span style={{ width: `${progress.total ? (progress.frame / progress.total) * 100 : 4}%` }} /></div></div>}
      {guidance && <div className="animator-guidance"><video key={guidance} src={fileUrl(guidance)} controls preload="metadata" /><div><strong>Previz attached as guidance</strong><p className="small dim">Generate video opens Create with the shot prompt, dialogue, character and this clip as &lt;Video 1&gt;. H3 follows its staging, performance, camera and timing.</p></div></div>}
      <div className="animator-host" ref={host} />
      {!films.length && !busy && <p className="dim">Create a film and add a shot before opening the 3D Editor.</p>}
    </div>
  )
}
