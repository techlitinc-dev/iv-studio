// Scene Builder: a fast in-app 3D previz of one film scene. The stage, the cast as figures (or rigged .glb
// models), walk paths over the beats and a keyed camera per shot cut — edited here, by Hermes through the
// builder_* MCP tools, or both at once. Rendering a cut makes it the shot's guidance video, exactly like a
// Blender render (src/service/scenebuilder.js draws it headless).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Stage from './Stage'
import { activeCut, buildContent, cameraAt, castAt, createViewport, moveKeysOf, poseAt } from './scenebuilder3d'

const SB = () => window.ivstudio.sceneBuilder
const P = () => window.ivstudio.productions
const H = () => window.ivstudio.blenderMcp
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}.${Math.floor((s % 1) * 10)}`

export default function SceneBuilderPage({ notify, go }) {
  const [films, setFilms] = useState([])
  const [filmId, setFilmId] = useState('')
  const [production, setProduction] = useState(null)
  const [sceneId, setSceneId] = useState('')
  const [doc, setDoc] = useState(null)
  const [selected, setSelected] = useState(null) // { type: 'cast' | 'prop' | 'cut', id | index }
  const [t, setT] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [shotView, setShotView] = useState(true)
  const [naturalMotion, setNaturalMotion] = useState(true)
  const [busy, setBusy] = useState('')
  const [hermesOpen, setHermesOpen] = useState(false)
  const [hermes, setHermes] = useState({ installed: false, run: null })
  const [idea, setIdea] = useState('')
  const [tab, setTab] = useState('shots')

  const mount = useRef(null)
  const vp = useRef(null)
  const figures = useRef(new Map())
  const docRef = useRef(null)
  const tRef = useRef(0)
  const playingRef = useRef(false)
  const shotViewRef = useRef(true)
  const dirtyUntil = useRef(0)
  const saveTimer = useRef(null)
  const drag = useRef(null)

  docRef.current = doc
  tRef.current = t
  playingRef.current = playing
  shotViewRef.current = shotView

  const total = useMemo(() => Math.max(1, ...(doc?.cuts || []).map((c) => c.to), ...(doc?.moves || []).flatMap((m) => (m.keys || []).map((k) => k.t))), [doc])

  // ---------- data ----------
  useEffect(() => {
    P().list().then((list) => {
      setFilms(list)
      if (list[0]) setFilmId((id) => id || list[0].id)
    }, (err) => notify(err.message))
    H().hermesStatus().then(setHermes, () => {})
    const off = H().onHermes((run) => setHermes((current) => ({ ...current, run })))
    return () => off()
  }, [])

  useEffect(() => {
    setProduction(null)
    setSceneId('')
    if (!filmId) return
    P().get(filmId).then((film) => {
      setProduction(film)
      if (film.scenes?.[0]) setSceneId(film.scenes[0].id)
    }, (err) => notify(err.message))
  }, [filmId])

  useEffect(() => {
    setDoc(null)
    setSelected(null)
    setT(0)
    setPlaying(false)
    if (!filmId || !sceneId) return
    SB().get(filmId, sceneId).then(setDoc, (err) => notify(err.message))
  }, [filmId, sceneId])

  // Hermes and the MCP tools edit the same document file: poll and adopt outside changes when we're idle.
  useEffect(() => {
    if (!filmId || !sceneId) return
    const timer = setInterval(() => {
      if (Date.now() < dirtyUntil.current || drag.current) return
      SB().get(filmId, sceneId).then((next) => {
        if (next.revision !== docRef.current?.revision && next.updatedAt !== docRef.current?.updatedAt) setDoc(next)
      }, () => {})
    }, 2500)
    return () => clearInterval(timer)
  }, [filmId, sceneId])

  const update = useCallback((fn, { save = true } = {}) => {
    setDoc((current) => {
      if (!current) return current
      const next = JSON.parse(JSON.stringify(current))
      fn(next)
      if (save) {
        dirtyUntil.current = Date.now() + 3000
        clearTimeout(saveTimer.current)
        saveTimer.current = setTimeout(() => {
          SB().save(filmId, sceneId, docRef.current).then((saved) => setDoc((d) => (d && d.revision === saved.revision - 1 ? saved : d)), (err) => notify(err.message))
        }, 700)
      }
      return next
    })
  }, [filmId, sceneId])

  // ---------- viewport ----------
  useEffect(() => {
    if (!mount.current) return
    vp.current = createViewport(mount.current)
    let raf
    let last = performance.now()
    const loop = (now) => {
      const dt = (now - last) / 1000
      last = now
      if (playingRef.current && docRef.current) {
        setT((cur) => {
          const next = cur + dt
          return next >= totalRef.current ? 0 : next
        })
      }
      if (vp.current) {
        vp.current.controls.enabled = !drag.current && !shotViewRef.current
        vp.current.controls.update()
        vp.current.renderer.render(vp.current.scene, vp.current.camera)
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(raf)
      vp.current?.dispose()
      vp.current = null
    }
  }, [])
  const totalRef = useRef(1)
  totalRef.current = total

  // rebuild the 3D content when the document changes; pose at the playhead
  useEffect(() => {
    if (!vp.current || !doc) return
    let live = true
    buildContent(vp.current, doc, { readModel: (f) => SB().readModel(f) }).then((map) => {
      if (!live) return
      figures.current = map
      poseAt(vp.current, docRef.current, figures.current, tRef.current, { shotView: shotViewRef.current })
    })
    return () => (live = false)
  }, [doc])

  // pose on scrub / view toggle
  useEffect(() => {
    if (vp.current && docRef.current) poseAt(vp.current, docRef.current, figures.current, t, { shotView })
  }, [t, shotView])

  // drag figures and props on the ground
  useEffect(() => {
    const el = mount.current
    if (!el || !doc) return
    const down = (e) => {
      const hit = vp.current?.pick(e.clientX, e.clientY)
      if (!hit) return setSelected(null)
      setSelected(hit.kind === 'cut' ? hit : { type: hit.kind, id: hit.id })
      if (hit.kind === 'cast' || hit.kind === 'prop') {
        drag.current = { ...hit, moved: false }
        el.setPointerCapture?.(e.pointerId)
      }
    }
    const move = (e) => {
      if (!drag.current || !vp.current) return
      const at = vp.current.ground(e.clientX, e.clientY)
      if (!at) return
      drag.current.moved = true
      const f = drag.current.kind === 'cast' ? figures.current.get(drag.current.id)?.group : vp.current.content.children.find((o) => o.userData?.kind === 'prop' && o.userData.id === drag.current.id)
      if (f) {
        f.position.x = at.x
        f.position.z = at.z
        if (drag.current.kind === 'prop') f.position.y = (f.geometry?.parameters?.height || 1) / 2
      }
    }
    const up = () => {
      const d = drag.current
      drag.current = null
      if (!d?.moved) return
      const f = d.kind === 'cast' ? figures.current.get(d.id)?.group : vp.current.content.children.find((o) => o.userData?.kind === 'prop' && o.userData.id === d.id)
      if (!f) return
      update((next) => {
        if (d.kind === 'cast') {
          const c = next.cast.find((x) => x.id === d.id)
          if (c) (c.x = +f.position.x.toFixed(2)), (c.z = +f.position.z.toFixed(2))
        } else {
          const p = next.stage.props.find((x) => x.id === d.id)
          if (p) (p.x = +f.position.x.toFixed(2)), (p.z = +f.position.z.toFixed(2))
        }
      })
    }
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    return () => {
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
    }
  }, [doc, update])

  // ---------- actions ----------
  const selCast = selected?.type === 'cast' ? doc?.cast.find((c) => c.id === selected.id) : null
  const selProp = selected?.type === 'prop' ? doc?.stage.props.find((p) => p.id === selected.id) : null
  const selCut = selected?.type === 'cut' ? doc?.cuts[selected.index] : null
  const cut = doc ? activeCut(doc, t) : null

  const keyPosition = () => {
    if (!selCast) return
    const at = castAt(doc, selCast, t)
    update((next) => {
      const c = next.cast.find((x) => x.id === selCast.id)
      let move = next.moves.find((m) => m.who === selCast.id)
      if (!move) next.moves.push((move = { who: selCast.id, keys: [] }))
      move.keys = [...move.keys.filter((k) => Math.abs(k.t - t) > 0.05), { t: +t.toFixed(2), x: at.x, z: at.z }].sort((a, b) => a.t - b.t)
      if (c && move.keys.length === 1) (c.x = at.x), (c.z = at.z)
    })
    notify(`Keyed ${selCast.name} at ${fmt(t)}.`, 'info')
  }

  const keyCamera = () => {
    const index = selCut ? selected.index : doc.cuts.indexOf(cut)
    if (index < 0) return notify('Pick a shot on the timeline first.')
    const c = doc.cuts[index]
    const key = {
      t: +Math.min(Math.max(t, c.from), c.to).toFixed(2),
      x: +vp.current.camera.position.x.toFixed(2),
      y: +vp.current.camera.position.y.toFixed(2),
      z: +vp.current.camera.position.z.toFixed(2),
      lx: +vp.current.controls.target.x.toFixed(2),
      ly: +vp.current.controls.target.y.toFixed(2),
      lz: +vp.current.controls.target.z.toFixed(2),
      fov: +vp.current.camera.fov.toFixed(1)
    }
    update((next) => {
      const cam = next.cuts[index].camera
      cam.keys = [...cam.keys.filter((k) => Math.abs(k.t - key.t) > 0.05), key].sort((a, b) => a.t - b.t)
    })
    setSelected({ type: 'cut', index })
    notify(`Camera keyed for ${c.label || `S${index + 1}`} at ${fmt(key.t)}.`, 'info')
  }

  const attachCut = async (index) => {
    const c = doc.cuts[index]
    if (!c.shotId) return notify('This cut is not linked to a shot.', 'error')
    setBusy(`attach-${index}`)
    try {
      await SB().save(filmId, sceneId, docRef.current)
      const out = await SB().attach(filmId, sceneId, c.shotId, { naturalMotion })
      notify(`${c.label || `S${index + 1}`} rendered and attached as its shot's guidance video — Open in Create and Film it now follow it as <Video 1>.`, 'info')
      window.ivstudio.files.reveal(out.file).catch(() => {})
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy('')
    }
  }

  const renderAll = async () => {
    setBusy('render')
    try {
      await SB().save(filmId, sceneId, docRef.current)
      const out = await SB().render(filmId, sceneId, { naturalMotion })
      notify(`Scene rendered (${out.duration.toFixed(1)}s).`, 'info')
      window.ivstudio.files.reveal(out.file).catch(() => {})
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy('')
    }
  }

  const askHermes = async () => {
    const text = idea.trim() || `Block this scene on the Scene Builder stage: place the cast from the story, build the set with props, give moving characters walk paths, and key each cut's camera to frame the action. Do not render.`
    setBusy('hermes')
    try {
      const run = await SB().hermes(text, { filmId, sceneId })
      setHermes((current) => ({ ...current, run }))
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy('')
    }
  }

  const pickModel = async (castId) => {
    const [file] = await window.ivstudio.files.pick('model')
    if (!file) return
    update((next) => {
      const c = next.cast.find((x) => x.id === castId)
      if (c) c.glb = file
    })
  }

  if (!doc) {
    return (
      <div className="scenebuilder-page flow-page">
        <Stage effect="burst" art="previz" title="Scene Builder" kicker="Block the scene in 3D, then generate it" back={go && { label: 'Projects', onClick: () => go('projects') }} />
        <p className="dim small scenebuilder-empty">{filmId && !production?.scenes?.length ? 'This film has no scenes yet — plan it in Projects first.' : 'Loading…'}</p>
        <div className="scenebuilder-pickers">
          <label>Film<select value={filmId} onChange={(e) => setFilmId(e.target.value)}>{films.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
          {production?.scenes?.length > 0 && <label>Scene<select value={sceneId} onChange={(e) => setSceneId(e.target.value)}>{production.scenes.map((sc, i) => <option key={sc.id} value={sc.id}>{`S${String(i + 1).padStart(2, '0')} · ${sc.heading || sc.location || 'Untitled'}`}</option>)}</select></label>}
        </div>
      </div>
    )
  }

  return (
    <div className="scenebuilder-page flow-page">
      <div className="scenebuilder-topbar">
        <button className="btn btn-small" onClick={() => go && go('projects')} title="Back to Projects">←</button>
        <strong className="scenebuilder-title">Scene Builder</strong>
        <select value={filmId} onChange={(e) => setFilmId(e.target.value)}>{films.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select>
        <select value={sceneId} onChange={(e) => setSceneId(e.target.value)}>{(production?.scenes || []).map((sc, i) => <option key={sc.id} value={sc.id}>{`S${String(i + 1).padStart(2, '0')} · ${sc.heading || sc.location || 'Untitled'}`}</option>)}</select>
        <span className="small dim">{doc.saved ? `saved · rev ${doc.revision}` : 'new — saves on your first change'}</span>
        <span className="scenebuilder-spacer" />
        <label className="small scenebuilder-toggle" title="The render draws the figures as dark silhouettes: the video model reads the camera, cuts and blocking but invents natural body motion instead of copying the mannequins"><input type="checkbox" checked={naturalMotion} onChange={(e) => setNaturalMotion(e.target.checked)} /> Natural motion</label>
        <button className="btn btn-small" disabled={!!busy} onClick={renderAll}>{busy === 'render' ? 'Rendering…' : 'Render scene'}</button>
        <button className="btn btn-small" title="Start this scene over from the film's shots" disabled={!!busy} onClick={async () => { if (!window.confirm('Rebuild the scene from the film’s shots? Your stage, paths and camera keys go.')) return; setDoc(await SB().reset(filmId, sceneId)) }}>Reset</button>
        <button className={`btn btn-small ${hermesOpen ? 'btn-primary' : ''}`} onClick={() => setHermesOpen((v) => !v)}>Hermes</button>
      </div>

      <div className={`scenebuilder-main ${hermesOpen ? 'with-hermes' : ''}`}>
        <aside className="scenebuilder-side">
          <div className="scenebuilder-tabs">
            {['shots', 'cast', 'props'].map((name) => <button key={name} className={tab === name ? 'on' : ''} onClick={() => setTab(name)}>{name[0].toUpperCase() + name.slice(1)}</button>)}
          </div>
          {tab === 'shots' && (
            <div className="scenebuilder-list">
              {doc.cuts.map((c, i) => {
                const shot = production?.scenes?.find((s) => s.id === sceneId)?.shots?.find((sh) => sh.id === c.shotId)
                return (
                  <button key={i} className={`scenebuilder-item ${selected?.type === 'cut' && selected.index === i ? 'on' : ''}`} onClick={() => { setSelected({ type: 'cut', index: i }); setT(c.from) }}>
                    <strong>{c.label || `S${i + 1}`}</strong>
                    <span className="small dim">{c.from.toFixed(1)}s–{c.to.toFixed(1)}s · {c.camera.keys.length} cam key{c.camera.keys.length === 1 ? '' : 's'}{shot?.guidance ? ' · guidance ✓' : ''}</span>
                    <span className="small">{shot?.action || shot?.camera || ''}</span>
                  </button>
                )
              })}
              <p className="small dim">Click a shot, orbit to the framing you want, then “Key camera at playhead”.</p>
            </div>
          )}
          {tab === 'cast' && (
            <div className="scenebuilder-list">
              {doc.cast.map((c) => (
                <button key={c.id} className={`scenebuilder-item ${selected?.id === c.id ? 'on' : ''}`} onClick={() => setSelected({ type: 'cast', id: c.id })}>
                  <span className="scenebuilder-dot" style={{ background: c.color }} />
                  <strong>{c.name}</strong>
                  <span className="small dim">{moveKeysOf(doc, c.id).length} keys{c.glb ? ' · 3D model' : ''}</span>
                </button>
              ))}
              <form className="scenebuilder-add" onSubmit={(e) => { e.preventDefault(); const name = e.target.name.value.trim(); if (!name) return; e.target.reset(); update((next) => next.cast.push({ id: Math.random().toString(36).slice(2, 8), name, color: ['#e8734a', '#4a90e8', '#57b56a', '#c65bb0', '#d9a83c'][next.cast.length % 5], x: 0, z: 0, facing: 0, glb: null })) }}>
                <input name="name" placeholder="Add a person…" />
                <button className="btn btn-small" type="submit">Add</button>
              </form>
            </div>
          )}
          {tab === 'props' && (
            <div className="scenebuilder-list">
              {doc.stage.props.map((p) => (
                <button key={p.id} className={`scenebuilder-item ${selected?.id === p.id ? 'on' : ''}`} onClick={() => setSelected({ type: 'prop', id: p.id })}>
                  <strong>{p.name}</strong>
                  <span className="small dim">{p.shape} · {p.w}×{p.d}×{p.h} m</span>
                </button>
              ))}
              <form className="scenebuilder-add" onSubmit={(e) => { e.preventDefault(); const name = e.target.name.value.trim(); if (!name) return; e.target.reset(); update((next) => next.stage.props.push({ id: Math.random().toString(36).slice(2, 8), name, shape: 'box', x: 0, z: 0, w: 1, d: 1, h: 1, color: '#8a8f98' })) }}>
                <input name="name" placeholder="Add a prop (bed, table, car)…" />
                <button className="btn btn-small" type="submit">Add</button>
              </form>
              <div className="scenebuilder-stageform small">
                <label>Stage <select value={doc.stage.kind} onChange={(e) => update((next) => (next.stage.kind = e.target.value))}><option value="room">Room</option><option value="outdoor">Outdoor</option></select></label>
                <label>Width <input type="number" min="4" max="200" value={doc.stage.w} onChange={(e) => update((next) => (next.stage.w = Number(e.target.value) || next.stage.w))} /></label>
                <label>Depth <input type="number" min="4" max="200" value={doc.stage.d} onChange={(e) => update((next) => (next.stage.d = Number(e.target.value) || next.stage.d))} /></label>
              </div>
            </div>
          )}

          {(selCast || selProp || selCut) && (
            <div className="scenebuilder-inspector">
              {selCast && (
                <>
                  <div className="blender-panel-head"><span className="mono small dim">{selCast.name.toUpperCase()}</span></div>
                  <label className="small">Facing <input type="range" min="-180" max="180" value={selCast.facing || 0} onChange={(e) => update((next) => (next.cast.find((x) => x.id === selCast.id).facing = Number(e.target.value)))} /></label>
                  <div className="media-actions">
                    <button className="btn btn-small btn-primary" onClick={keyPosition} title="Record where this character stands at the playhead as a walk-path key">Key position at playhead</button>
                    {moveKeysOf(doc, selCast.id).length > 0 && <button className="btn btn-small" onClick={() => update((next) => (next.moves = next.moves.filter((m) => m.who !== selCast.id)))}>Clear path</button>}
                  </div>
                  <div className="media-actions">
                    <button className="btn btn-small" onClick={() => pickModel(selCast.id)} title="A rigged .glb from 3D Rigging (mesh2motion): drawn and animated instead of the figure">{selCast.glb ? 'Change 3D model…' : 'Use a rigged .glb…'}</button>
                    {selCast.glb && <button className="btn btn-small" onClick={() => update((next) => (next.cast.find((x) => x.id === selCast.id).glb = null))}>Back to figure</button>}
                    <button className="btn btn-small" onClick={() => { update((next) => { next.cast = next.cast.filter((x) => x.id !== selCast.id); next.moves = next.moves.filter((m) => m.who !== selCast.id) }); setSelected(null) }}>Remove</button>
                  </div>
                </>
              )}
              {selProp && (
                <>
                  <div className="blender-panel-head"><span className="mono small dim">{selProp.name.toUpperCase()}</span></div>
                  <div className="scenebuilder-stageform small">
                    {[['w', 'W'], ['d', 'D'], ['h', 'H']].map(([k, lab]) => <label key={k}>{lab} <input type="number" min="0.1" step="0.5" value={selProp[k]} onChange={(e) => update((next) => (next.stage.props.find((x) => x.id === selProp.id)[k] = Math.max(0.1, Number(e.target.value) || 0.1)))} /></label>)}
                    <label>Color <input type="color" value={selProp.color} onChange={(e) => update((next) => (next.stage.props.find((x) => x.id === selProp.id).color = e.target.value))} /></label>
                  </div>
                  <div className="media-actions"><button className="btn btn-small" onClick={() => { update((next) => (next.stage.props = next.stage.props.filter((x) => x.id !== selProp.id))); setSelected(null) }}>Remove</button></div>
                </>
              )}
              {selCut && (
                <>
                  <div className="blender-panel-head"><span className="mono small dim">{selCut.label || `SHOT ${selected.index + 1}`} CAMERA</span></div>
                  <div className="media-actions">
                    <button className="btn btn-small btn-primary" onClick={keyCamera} title="Orbit to the framing you want (Free view), then record it as a key at the playhead">Key camera at playhead</button>
                  </div>
                  <div className="scenebuilder-keys">
                    {selCut.camera.keys.map((k, ki) => (
                      <div key={ki} className="small scenebuilder-keyrow">
                        <button className="link-btn small" onClick={() => setT(k.t)}>{fmt(k.t)}</button>
                        <span className="dim">({k.x}, {k.y}, {k.z}) → ({k.lx}, {k.ly}, {k.lz}) · {k.fov}°</span>
                        <button className="link-btn small" onClick={() => update((next) => (next.cuts[selected.index].camera.keys = next.cuts[selected.index].camera.keys.filter((_, x) => x !== ki)))}>✕</button>
                      </div>
                    ))}
                    {!selCut.camera.keys.length && <p className="small dim">No keys: the render holds a default view.</p>}
                  </div>
                  {selCut.shotId && <div className="media-actions"><button className="btn btn-small btn-primary" disabled={!!busy} onClick={() => attachCut(selected.index)} title="Render just this shot's cut and make it the shot's guidance video (<Video 1>)">{busy === `attach-${selected.index}` ? 'Rendering…' : 'Render & attach to shot'}</button></div>}
                </>
              )}
            </div>
          )}
        </aside>

        <div className="scenebuilder-stage-wrap">
          <div className="scenebuilder-viewbar small">
            <button className={`link-btn small ${!shotView ? 'on' : ''}`} onClick={() => setShotView(false)} title="Orbit freely to compose; Key camera records this view">Free view</button>
            <button className={`link-btn small ${shotView ? 'on' : ''}`} onClick={() => setShotView(true)} title="Look through the cut's keyed camera at the playhead">Shot view</button>
            <span className="dim">· drag figures and props to move them</span>
            <span className="scenebuilder-spacer" />
            <button className="link-btn small" onClick={keyCamera} title="Record the current view as a camera key on the selected (or current) shot">+ Camera key</button>
          </div>
          <div className="scenebuilder-viewport" ref={mount} />
          <div className="scenebuilder-timeline">
            <div className="scenebuilder-transport">
              <button className="btn btn-small" onClick={() => setPlaying((p) => !p)}>{playing ? '❚❚' : '▶'}</button>
              <button className="btn btn-small" onClick={() => { setPlaying(false); setT(0) }}>⏮</button>
              <span className="mono small">{fmt(t)} / {fmt(total)}</span>
              {cut && <span className="small dim">· {cut.label || 'shot'}{shotView ? ' camera' : ''}</span>}
            </div>
            <div
              className="scenebuilder-ruler"
              onPointerDown={(e) => {
                const r = e.currentTarget.getBoundingClientRect()
                const seek = (ev) => setT(Math.max(0, Math.min(total, ((ev.clientX - r.left) / r.width) * total)))
                seek(e)
                const move = (ev) => seek(ev)
                const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
                window.addEventListener('pointermove', move)
                window.addEventListener('pointerup', up)
              }}
            >
              {doc.cuts.map((c, i) => (
                <div key={i} className={`scenebuilder-cutbar ${selected?.type === 'cut' && selected.index === i ? 'on' : ''}`} style={{ left: `${(c.from / total) * 100}%`, width: `${(Math.max(0.2, c.to - c.from) / total) * 100}%` }} onPointerDown={(e) => { e.stopPropagation(); setSelected({ type: 'cut', index: i }); setT(c.from) }}>{c.label || `S${i + 1}`}</div>
              ))}
              <div className="scenebuilder-playhead" style={{ left: `${(t / total) * 100}%` }} />
            </div>
            {selCast && (
              <div className="scenebuilder-keytrack small">
                <span className="dim">{selCast.name}:</span>
                {moveKeysOf(doc, selCast.id).map((k, ki) => <button key={ki} className="scenebuilder-keydot" style={{ left: `${(k.t / total) * 100}%` }} title={`${fmt(k.t)} · (${k.x}, ${k.z})`} onClick={() => setT(k.t)} />)}
              </div>
            )}
          </div>
        </div>

        {hermesOpen && (
          <aside className="scenebuilder-hermes">
            <div className="blender-panel-head"><span className="mono small dim">HERMES · SCENE BUILDER</span><span className="small dim">{hermes.installed ? 'ready' : 'not installed'}</span></div>
            <textarea rows={5} value={idea} onChange={(e) => setIdea(e.target.value)} placeholder="e.g. Block this scene: the hikers reach the trailhead, Omkar checks his phone, wide camera slowly pushing in." />
            <div className="media-actions">
              <button className="btn btn-primary btn-small" disabled={!hermes.installed || busy === 'hermes' || hermes.run?.status === 'running'} onClick={askHermes}>{hermes.run?.status === 'running' ? 'Hermes is working…' : 'Ask Hermes to block it'}</button>
              {hermes.run?.status === 'running' && <button className="btn btn-small" onClick={() => H().stopHermes()}>Stop</button>}
            </div>
            {!hermes.installed && <p className="small pink">Install Hermes in Settings → Agents, or block the scene by hand — everything Hermes does, you can do here.</p>}
            {hermes.run && (
              <div className="blender-mcp-hermes-run">
                <strong>{hermes.run.name} · {hermes.run.status}</strong>
                {hermes.run.say && <p className="small">{hermes.run.say}</p>}
                <ol>{(hermes.run.steps || []).slice(-10).map((step, i) => <li key={`${step.id || step.tool}-${i}`} className={step.error ? 'pink' : ''}>{step.label || step.tool}{step.error ? ` · ${step.error}` : ''}</li>)}</ol>
              </div>
            )}
            <p className="small dim">Hermes edits the same document you see — its changes appear on the stage within a couple of seconds, and every one of them is yours to adjust.</p>
          </aside>
        )}
      </div>
    </div>
  )
}
