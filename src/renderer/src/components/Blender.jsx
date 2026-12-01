import { useEffect, useRef, useState } from 'react'
import { fileUrl } from './edit/model'
import { ask } from './Confirm'
import { Step, Choices, Summary, SummaryDock, SummaryFrame } from './FlowKit'
import Stage from './Stage'

// Blender (its own sidebar page, blender.js): a film leaves as a bundle — film.json with every scene, shot,
// prompt, staging board and camera, the shot list and the media — Blender builds the greybox previz from it
// (a camera per shot on the timeline markers, mannequins walking the blocking), renders it here or in its own
// window, and the clips come back as runs: into the Library, an edit, or Create's reference mode.
const INCLUDE_TAKES = [
  [false, 'No takes', 'Sketches, faces, places and voice lines only — a small, quick bundle'],
  [true, 'Include takes', 'Also copies the shots’ rendered videos, so the .blend’s timeline can hold them (can be large)']
]
const base = (p) => String(p || '').split(/[\\/]/).pop()

export default function Blender({ notify, openEdit, videoToCreate, go }) {
  const [films, setFilms] = useState([])
  const [filmId, setFilmId] = useState('')
  const [scenes, setScenes] = useState(null) // the picked film's scenes, for the export picker
  const [sceneSel, setSceneSel] = useState(() => new Set())
  const [split, setSplit] = useState(false)
  const [takes, setTakes] = useState(false)
  const [status, setStatus] = useState(null)
  const [runs, setRuns] = useState([])
  const [exportDir, setExportDir] = useState('')
  const [working, setWorking] = useState('')
  const [progress, setProgress] = useState(null)
  const building = useRef(false)

  const reload = () => {
    window.ivstudio.blender.status().then(setStatus, () => {})
    window.ivstudio.blender.runs().then(setRuns, () => {})
  }
  useEffect(() => {
    reload()
    window.ivstudio.productions.list().then((list) => {
      setFilms(list)
      if (list[0]) setFilmId((id) => id || list[0].id)
    }, () => {})
    const offProgress = window.ivstudio.blender.onProgress((p) => setProgress(p))
    // the simple link add-on dropped renders (and maybe an attach flag) in a bundle's out/
    // (optional: a preload from before onChanged existed just skips the live updates)
    const offChanged =
      window.ivstudio.blender.onChanged?.((e) => {
        reload()
        if (e?.type === 'attached') notify(`From Blender: ${e.attached.length} clip${e.attached.length === 1 ? '' : 's'} attached as guidance videos${e.missed?.length ? `, ${e.missed.length} unmatched` : ''}.`, 'info')
      }) ?? (() => {})
    return () => (offProgress(), offChanged())
  }, [])
  // the picked film's scenes, for the export picker (all selected by default)
  useEffect(() => {
    if (!filmId) return setScenes(null)
    let off = false
    window.ivstudio.productions
      .get(filmId)
      .then((v) => {
        if (off) return
        const list = (v.scenes || []).map((sc, i) => ({ id: sc.id, n: i + 1, heading: sc.heading || `Scene ${i + 1}`, shots: (sc.shots || []).length }))
        setScenes(list)
        setSceneSel(new Set(list.filter((sc) => sc.shots).map((sc) => sc.id)))
      })
      .catch(() => setScenes(null))
    return () => {
      off = true
    }
  }, [filmId])
  const film = films.find((f) => f.id === filmId) || null
  const exports = status?.exports || []
  const current = exports.find((e) => e.dir === exportDir) || exports[0] || null
  const blenderReady = !!status?.exe
  const toggleScene = (id) =>
    setSceneSel((cur) => {
      const next = new Set(cur)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  async function doExport() {
    if (!filmId) return
    if (scenes && !sceneSel.size) return notify('Pick at least one scene to export.', 'error')
    setWorking('export')
    try {
      const picked = scenes && sceneSel.size < scenes.length ? [...sceneSel] : null
      const r = await window.ivstudio.blender.export(filmId, { takes, split, ...(picked && { scenes: picked }) })
      setExportDir(r.dir)
      notify(`Exported “${r.name}”: ${r.scenes} scene${r.scenes === 1 ? '' : 's'}, ${r.shots} shots, ${r.media} files${r.split ? ' — one .blend per scene' : ''}.`, 'info')
      reload()
    } catch (err) {
      notify(err.message)
    } finally {
      setWorking('')
    }
  }
  async function build(gui) {
    if (!current || building.current) return
    building.current = true
    setWorking(gui ? 'gui' : 'build')
    setProgress(null)
    if (!gui) notify(current.split ? 'Blender is writing the scene files and rendering every shot. The clips land below as they come.' : 'Blender is building and rendering the previz. The clips land below as they come.', 'info')
    try {
      if (gui) {
        await window.ivstudio.blender.openGui(current.dir)
        notify(
          current.split
            ? `Scene files written to ${current.dir}/scenes — open one in Blender, work on it, then "Export to IV Studio" from its sidebar (or Check for new renders here).`
            : 'Blender is opening with the previz built. Render there (Ctrl+F12), then “Check for new renders” here.',
          'info'
        )
      } else {
        const r = await window.ivstudio.blender.build(current.dir)
        notify(r.rendered ? `The previz is back: ${r.rendered} clip${r.rendered === 1 ? '' : 's'} imported.` : 'Blender finished, but no new clips came out.', r.rendered ? 'info' : 'error')
      }
    } catch (err) {
      notify(err.message)
    } finally {
      building.current = false
      setWorking('')
      setProgress(null)
      reload()
    }
  }
  async function chooseExe() {
    try {
      const s = await window.ivstudio.blender.chooseExe()
      if (s) setStatus(s)
    } catch (err) {
      notify(err.message)
    }
  }
  async function sync() {
    const added = await window.ivstudio.blender.sync().catch((err) => (notify(err.message), []))
    notify(added.length ? `${added.length} new clip${added.length === 1 ? '' : 's'} imported.` : 'Nothing new in the export folders yet.', 'info')
    reload()
  }
  async function importVideo() {
    try {
      const r = await window.ivstudio.blender.import()
      if (r) {
        notify(`Imported “${r.title}”.`, 'info')
        reload()
      }
    } catch (err) {
      notify(err.message)
    }
  }
  // Import from Blender: the clips become their shots' guidance videos — Film it sends each as <Video 1>
  // and H3 follows its camera move and blocking (productions.js shotRequest).
  async function attachAll() {
    if (!current?.filmId) return
    setWorking('attach')
    try {
      const r = await window.ivstudio.blender.attachGuidance(current.filmId, current.dir)
      notify(
        r.attached.length
          ? `${r.attached.length} clip${r.attached.length === 1 ? '' : 's'} attached as guidance videos${r.missed.length ? `; ${r.missed.length} matched no shot (${r.missed.join(', ')})` : ''}. Film it now follows them.`
          : `No clips matched a shot${r.missed.length ? `: ${r.missed.join(', ')}` : ''}.`,
        r.attached.length ? 'info' : 'error'
      )
    } catch (err) {
      notify(err.message)
    } finally {
      setWorking('')
    }
  }
  async function attachOne(r) {
    const exp = exports.find((e) => e.dir === r.bundle)
    if (!exp?.filmId) return notify('That clip’s bundle has no film linked.', 'error')
    try {
      const out = await window.ivstudio.blender.attachGuidance(exp.filmId, r.bundle, { file: r.file })
      notify(out.attached.length ? `Attached to shot ${out.attached[0].label} as its guidance video.` : `“${r.title}” matched no shot in ${exp.name}.`, out.attached.length ? 'info' : 'error')
    } catch (err) {
      notify(err.message)
    }
  }
  async function toEdit(r) {
    try {
      const e = await window.ivstudio.library.toEdit({ file: { path: r.file }, label: r.title, type: 'video' })
      openEdit?.(e.id)
    } catch (err) {
      notify(err.message)
    }
  }
  async function remove(r) {
    if (!(await ask({ title: `Delete “${r.title}”?`, message: r.file?.includes('blender') ? 'The clip in Techlit Studio’s data folder goes too.' : 'Only the entry here goes; the file stays where it is.', confirm: 'Delete', danger: true }))) return
    await window.ivstudio.blender.deleteRun(r.id).catch((err) => notify(err.message))
    reload()
  }

  const progressText = progress ? (progress.kind === 'shot' ? `Rendering shot ${progress.i}/${progress.total} (${progress.label})` : progress.kind === 'build' ? `Building scene ${progress.i}/${progress.total} ${progress.label}` : progress.label) : ''
  const facts = [
    ['Film', film ? film.name : 'none picked'],
    ['Scenes', film ? String(film.scenes) : '—'],
    ['Shots', film ? String(film.shots) : '—'],
    ['Takes in bundle', takes ? 'yes' : 'no'],
    ['Blender', status ? (status.exe ? `found${status.version ? ` · ${status.version}` : ''}` : 'not found') : 'checking…']
  ]
  const action = { label: working === 'export' ? 'Exporting…' : 'Export to Blender', onClick: doExport, disabled: !film || !!working }
  return (
    <div className="previz-page create-v2 flow-page">
      <Stage effect="burst" art="previz" title="Blender" kicker="A film out, a greybox previz back">
        <p className="stage-note small">
          Export a whole film — every scene, shot, prompt, staging board, camera and sketch — as a bundle Blender understands. Blender builds the greybox previz from it (one timeline, a camera per shot, mannequins walking the blocking) and renders it, here or in its own window. The clips come back below, with their camera data, ready for the Library, an edit, or Create’s reference mode.
        </p>
      </Stage>

      <div className="create-layout">
        <div className="create-steps">
          <Step n={1} title="The film" sub="Everything the film knows goes along: scenes, shots, prompts, staging boards, cameras, cast, places and sketches.">
            {films.length === 0 ? (
              <p className="small dim">
                No films yet.{' '}
                <button className="link-btn small" onClick={() => go?.('projects')}>
                  Start one on the Projects page
                </button>{' '}
                — the Blender page exports a film’s shots.
              </p>
            ) : (
              <label className="previz-character small">
                Film{' '}
                <select value={filmId} onChange={(e) => setFilmId(e.target.value)}>
                  {films.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.scenes} scenes, {f.shots} shots)
                    </option>
                  ))}
                </select>
              </label>
            )}
            {scenes && scenes.length > 1 && (
              <div className="blender-scenes">
                <div className="blender-scenes-head">
                  <span className="mono small dim">Scenes to export</span>
                  <button className="link-btn mono small" onClick={() => setSceneSel(new Set(scenes.filter((sc) => sc.shots).map((sc) => sc.id)))}>
                    All
                  </button>
                  <button className="link-btn mono small" onClick={() => setSceneSel(new Set())}>
                    None
                  </button>
                </div>
                <div className="blender-scenes-list">
                  {scenes.map((sc) => (
                    <label key={sc.id} className={`blender-scene ${sc.shots ? '' : 'empty'}`}>
                      <input type="checkbox" checked={sceneSel.has(sc.id)} disabled={!sc.shots} onChange={() => toggleScene(sc.id)} />
                      <span className="mono small pink">S{sc.n}</span>
                      <span className="small blender-scene-heading">{sc.heading}</span>
                      <span className="dim small">{sc.shots ? `${sc.shots} shots` : 'no shots'}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            <Choices label="Media" options={INCLUDE_TAKES} value={takes} onChange={setTakes} />
            <Choices
              label="Layout"
              options={[
                [false, 'One timeline', 'The whole film in one Blender scene, shots back to back'],
                [true, 'One .blend per scene', 'scenes/Scene_01.blend, Scene_02.blend… — open and manage one scene at a time']
              ]}
              value={split}
              onChange={setSplit}
            />
          </Step>

          <Step n={2} title="Export" sub="A folder with film.json (everything, as data), the shot list, the media, and the Blender script that builds the previz.">
            {current ? (
              <p className="small">
                Latest export: <span className="mono">{current.name}</span> — {current.scenes} scenes, {current.shots} shots{current.split ? `, ${current.sceneFiles || 'no'} scene files` : ''}, {current.rendered} rendered.{' '}
                <button className="link-btn small" onClick={() => window.ivstudio.files.reveal({ path: current.dir })}>
                  Show folder
                </button>
              </p>
            ) : (
              <p className="small dim">Nothing exported yet.</p>
            )}
            {exports.length > 1 && (
              <label className="previz-character small">
                Work on{' '}
                <select value={current?.dir || ''} onChange={(e) => setExportDir(e.target.value)}>
                  {exports.map((e) => (
                    <option key={e.dir} value={e.dir}>
                      {e.name} · {new Date(e.createdAt).toLocaleString()}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </Step>

          <Step n={3} title="The previz, in Blender" sub="Blender builds the scene from the bundle and renders each shot grey-on-grey. No add-on needed; Blender stays untouched.">
            {status && !status.exe && (
              <p className="small pink">
                Blender isn’t installed (or not where Techlit Studio looks). Get it from blender.org, or{' '}
                <button className="link-btn small" onClick={chooseExe}>
                  choose blender.exe
                </button>
                .
              </p>
            )}
            {status?.exe && (
              <p className="small dim">
                Using <span className="mono">{status.exe}</span>
                {status.version ? ` (Blender ${status.version})` : ''}.{' '}
                <button className="link-btn small" onClick={chooseExe}>
                  Choose another
                </button>
              </p>
            )}
            <div className="media-actions">
              <button className="btn btn-small" disabled={!current || !blenderReady || !!working} onClick={() => build(false)}>
                {working === 'build' ? 'Rendering in Blender…' : current?.split ? 'Build scene files and render' : 'Build and render the previz'}
              </button>
              <button className="btn btn-small" disabled={!current || !blenderReady || !!working} onClick={() => build(true)}>
                {working === 'gui' ? 'Opening…' : current?.split ? 'Build scene files only' : 'Open it in Blender'}
              </button>
            </div>
            {working === 'build' && <p className="small dim">{progressText || 'Blender is starting…'}</p>}
            <p className="small dim">
              {current?.split
                ? 'Split export: Blender writes scenes/Scene_01.blend, Scene_02.blend… — open one, work on it, then “Export to IV Studio” from the add-on’s sidebar (or Check for new renders here).'
                : '“Open it in Blender” builds the scene in Blender’s window instead — move the cameras, then render there (Ctrl+F12) and check for new renders below.'}
            </p>
          </Step>

          <Step n={4} title="Back in Techlit Studio" sub="The rendered clips, with their camera data. Attach them as guidance videos and Film it follows your camera work shot by shot.">
            <div className="media-actions">
              <button className="btn btn-small" onClick={sync} disabled={!!working}>
                Check for new renders
              </button>
              <button className="btn btn-small" onClick={importVideo} disabled={!!working}>
                Import a video…
              </button>
              {current?.filmId && (
                <button className="btn btn-small btn-primary" onClick={attachAll} disabled={!!working} title="Every clip in this bundle's out folder becomes its shot's guidance video: Film it sends it as <Video 1> and H3 follows its camera move and blocking">
                  {working === 'attach' ? 'Attaching…' : 'Attach all as guidance'}
                </button>
              )}
            </div>
          </Step>
        </div>

        <Summary label="Your Blender round trip" kind="Greybox previz" frame={<SummaryFrame aspect={film?.aspect || '16:9'} src={film?.cover ? fileUrl(film.cover) : null} tag="blender" />} facts={facts} action={action} note={status && !status.exe ? 'Blender itself is only needed for the previz step — exporting works without it.' : null} />
      </div>
      <SummaryDock facts={facts} action={action} />

      {runs.length > 0 && (
        <section className="audio-section previz-real">
          <div className="audio-section-head">
            <h2>
              Blender previz <span className="count">{runs.length}</span>
            </h2>
          </div>
          <div className="effects-grid">
            {runs.map((r) => (
              <div key={r.id} className="effects-run">
                {r.missing ? <div className="effects-run-wait mono small dim">The file is gone (moved or deleted).</div> : <video src={fileUrl(r.file)} controls loop preload="metadata" />}
                <div className="effects-run-foot">
                  <span className="small">
                    {r.title}
                    {r.camera && (
                      <span className="dim">
                        {' '}
                        · {r.camera.move}, {r.camera.lens} lens{r.people?.length ? ` · ${r.people.join(', ')}` : ''}
                      </span>
                    )}
                  </span>
                  <span className="effects-run-actions">
                    {!r.missing && (
                      <button className="btn btn-small" onClick={() => toEdit(r)}>
                        Add to edit
                      </button>
                    )}
                    {!r.missing && r.bundle && (
                      <button className="btn btn-small" onClick={() => attachOne(r)} title="Make this clip its shot's guidance video: Film it sends it as <Video 1> and H3 follows its camera move and blocking">
                        Attach as guidance
                      </button>
                    )}
                    {!r.missing && videoToCreate && (
                      <button className="btn btn-small" onClick={() => videoToCreate(r.file, r.prompt ? `${r.prompt}\nFollow <Video 1> for the staging, camera and timing.` : '')}>
                        Use as reference
                      </button>
                    )}
                    {!r.missing && (
                      <button className="link-btn small" onClick={() => window.ivstudio.files.reveal({ path: r.file })}>
                        Show file
                      </button>
                    )}
                    <button className="link-btn small" onClick={() => remove(r)}>
                      Delete
                    </button>
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
