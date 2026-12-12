import { useEffect, useRef, useState } from 'react'
import { fileUrl } from './edit/model'
import { ask } from './Confirm'
import { Step, Choices, Summary, SummaryDock, SummaryFrame } from './FlowKit'
import Stage from './Stage'
import BlenderShotPicker from './BlenderShotPicker'

// Blender (its own sidebar page, blender.js): direct export writes one ready-to-open .blend per film scene,
// with cameras, location blockouts and animated blocking. The portable bundle stays beside it for rendering
// here or in Blender; clips come back as runs for the Library, an edit, or Create's reference mode.
const INCLUDE_TAKES = [
  [false, 'No takes', 'Sketches, faces, places and voice lines only — a small, quick bundle'],
  [true, 'Include takes', 'Copies rendered videos into the bundle as linked, muted reference strips. Can be large; they are not packed into each .blend.']
]
const base = (p) => String(p || '').split(/[\\/]/).pop()
const productionScenes = (v) =>
  (v.scenes || []).map((sc, i) => ({
    id: sc.id,
    n: i + 1,
    heading: sc.heading || `Scene ${i + 1}`,
    actId: sc.actId || null,
    animatorNotes: sc.animatorNotes || '',
    shots: (sc.shots || []).map((sh, j) => ({
      id: sh.id,
      n: j + 1,
      action: sh.action || '',
      staging: sh.staging || '',
      camera: sh.camera || '',
      speaker: sh.speaker || '',
      line: sh.line || '',
      animatorNotes: sh.animatorNotes || '',
      voiceLine: sh.voiceLine || null,
      seconds: Number(sh.seconds) || 5,
      sketch: sh.sketch || null
    }))
  }))

export default function Blender({ notify, openEdit, videoToCreate, go, blenderIntent }) {
  const [films, setFilms] = useState([])
  const [filmId, setFilmId] = useState('')
  const [scenes, setScenes] = useState(null) // the picked film's scenes and shots, for the export picker
  const [acts, setActs] = useState([])
  const [shotSel, setShotSel] = useState(() => new Set())
  const [importShotId, setImportShotId] = useState('')
  const [split, setSplit] = useState(true)
  const [takes, setTakes] = useState(false)
  const [imageModels, setImageModels] = useState(null)
  const [imageModel, setImageModel] = useState('')
  const [sketchStyle, setSketchStyle] = useState('sketch')
  const [sketchProgress, setSketchProgress] = useState(null)
  const [status, setStatus] = useState(null)
  const [runs, setRuns] = useState([])
  const [exportDir, setExportDir] = useState('')
  const [working, setWorking] = useState('')
  const [exportError, setExportError] = useState('')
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
      const intended = blenderIntent?.filmId && list.find((f) => f.id === blenderIntent.filmId)
      if (intended) setFilmId(intended.id)
      else if (list[0]) setFilmId((id) => id || list[0].id)
    }, () => {})
    window.ivstudio.storyboard.models().then((models) => {
      setImageModels(models)
      const families = (models.families || []).filter((f) => f.ready && f.models?.length)
      const zimage = families.find((f) => f.id === 'zimage')
      setImageModel((current) => current || zimage?.models[0] || families[0]?.models[0] || '')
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
  // The picked film's scene and shot tree. Every shot starts selected; only an expanded scene renders
  // its shot cards, so a thousand-scene film does not put thousands of media nodes in the page.
  useEffect(() => {
    setScenes(null)
    setActs([])
    setShotSel(new Set())
    setImportShotId('')
    if (!filmId) return
    let off = false
    window.ivstudio.productions
      .get(filmId)
      .then((v) => {
        if (off) return
        const list = productionScenes(v)
        setScenes(list)
        setActs(v.acts || [])
        setShotSel(new Set(list.flatMap((sc) => sc.shots.map((sh) => sh.id))))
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
  const allShotIds = (scenes || []).flatMap((sc) => sc.shots.map((sh) => sh.id))
  const pickedScenes = (scenes || []).filter((sc) => sc.shots.some((sh) => shotSel.has(sh.id)))
  const pickedSeconds = pickedScenes.reduce((total, sc) => total + sc.shots.filter((sh) => shotSel.has(sh.id)).reduce((n, sh) => n + sh.seconds, 0), 0)

  async function saveScene(sceneId, patch) {
    try {
      const production = await window.ivstudio.productions.editScene(filmId, sceneId, patch)
      setScenes(productionScenes(production))
      setActs(production.acts || [])
    } catch (err) {
      notify(err.message)
    }
  }
  async function saveShot(sceneId, shotId, patch) {
    try {
      setScenes(productionScenes(await window.ivstudio.productions.editShot(filmId, sceneId, shotId, patch)))
    } catch (err) {
      notify(err.message)
    }
  }
  async function uploadAudio(sh) {
    setWorking(`audio:${sh.id}`)
    try {
      const [file] = await window.ivstudio.files.pick('audio')
      if (!file) return
      const result = await window.ivstudio.productions.useRecording(filmId, sh.id, file)
      setScenes(productionScenes(await window.ivstudio.productions.get(filmId)))
      notify(`Audio uploaded for the dialogue${result.line ? `: “${result.line}”` : ''}. Export the shot again to refresh its Blender sound strip.`, 'info')
    } catch (err) {
      notify(err.message)
    } finally {
      setWorking('')
    }
  }

  async function generateSketches() {
    if (!filmId || !shotSel.size || !imageModel) return notify('Pick at least one shot and an image model.')
    if (shotSel.size > 50) {
      const ok = await ask({ title: `Generate ${shotSel.size.toLocaleString()} previz images?`, message: `This queues one ${sketchStyle === 'previz' ? '3D blockout' : 'sketch'} image per selected shot with ${imageModel.split(/[\\/]/).pop()}. Large batches can take a long time.`, confirm: 'Generate images' })
      if (!ok) return
    }
    setWorking('sketches')
    setSketchProgress({ done: 0, total: shotSel.size })
    try {
      const made = await window.ivstudio.productions.sketch(filmId, { shotIds: [...shotSel], redo: true, model: imageModel, style: sketchStyle })
      const errors = []
      for (const [index, item] of made.entries()) {
        try {
          const deadline = Date.now() + 600000
          let result
          while (Date.now() < deadline) {
            result = await window.ivstudio.images.get(item.set)
            if (result.files?.length) break
            if (['error', 'cancelled'].includes(result.status)) throw new Error(result.error || 'Image generation was cancelled.')
            await new Promise((resolve) => setTimeout(resolve, 1000))
          }
          if (!result?.files?.length) throw new Error('Image generation timed out.')
        } catch (err) {
          errors.push(`${item.shot}: ${err.message}`)
        }
        setSketchProgress({ done: index + 1, total: made.length })
      }
      setScenes(productionScenes(await window.ivstudio.productions.get(filmId)))
      notify(errors.length ? `${made.length - errors.length} images generated; ${errors.length} failed. ${errors[0]}` : `${made.length} ${sketchStyle === 'previz' ? '3D previz' : 'sketch'} image${made.length === 1 ? '' : 's'} generated and ready for Blender export.`, errors.length ? 'error' : 'info')
    } catch (err) {
      notify(err.message)
    } finally {
      setWorking('')
      setSketchProgress(null)
    }
  }

  async function doExport() {
    if (!filmId) return
    if (scenes && !shotSel.size) return notify('Pick at least one shot to export.', 'error')
    setWorking('export')
    setProgress(null)
    setExportError('')
    try {
      const picked = scenes && shotSel.size < allShotIds.length ? [...shotSel] : null
      const opts = { takes, ...(picked && { shots: picked }) }
      const r = split ? await window.ivstudio.blender.exportBlend(filmId, opts) : await window.ivstudio.blender.export(filmId, { ...opts, split: false })
      setExportDir(r.dir)
      notify(
        split
          ? `Exported “${r.name}”: ${r.blends.length} ready-to-open .blend file${r.blends.length === 1 ? '' : 's'} in scenes/, with ${r.shots} shots and ${r.media} media files.`
          : `Exported “${r.name}”: ${r.scenes} scene${r.scenes === 1 ? '' : 's'}, ${r.shots} shots, ${r.media} files.`,
        'info'
      )
      reload()
    } catch (err) {
      setExportError(err.message)
      notify(err.message)
    } finally {
      setWorking('')
      setProgress(null)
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
      const target = (scenes || []).flatMap((sc) => sc.shots.map((sh) => ({ sc, sh }))).find(({ sh }) => sh.id === importShotId)
      const r = await window.ivstudio.blender.import(target ? { filmId, shotId: importShotId } : {})
      if (r) {
        notify(target ? `Uploaded “${r.title}” and attached it to shot ${target.sc.n}.${target.sh.n}.` : `Uploaded “${r.title}”.`, 'info')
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
  const importTarget = (scenes || []).flatMap((sc) => sc.shots.map((sh) => ({ sc, sh }))).find(({ sh }) => sh.id === importShotId) || null
  const progressPercent = progress?.i && progress?.total ? Math.round((progress.i / progress.total) * 100) : 0
  const facts = [
    ['Film', film ? film.name : 'none picked'],
    ['Selected', scenes ? `${pickedScenes.length} scenes · ${shotSel.size} shots` : '—'],
    ['Runtime', scenes ? `${pickedSeconds}s` : '—'],
    ['Output', split ? `${pickedScenes.length} .blend files` : 'One bundle'],
    ['Takes in bundle', takes ? 'yes' : 'no'],
    ['Blender', status ? (status.exe ? `found${status.version ? ` · ${status.version}` : ''}` : 'not found') : 'checking…']
  ]
  const action = { label: working === 'export' ? 'Exporting…' : split ? `Export ${shotSel.size || ''} shots to .blend` : 'Export selected shots', onClick: doExport, disabled: !film || !!working || !shotSel.size || (split && !blenderReady) }
  return (
    <div className="previz-page create-v2 flow-page blender-export-page">
      <Stage effect="burst" art="previz" title="Blender" kicker="Select shots. Build scenes. Keep directing.">
        <p className="stage-note small">
          Turn any part of your film into ready-to-open 3D scenes. Pick individual shots or whole scenes; Blender adds editable set dressing, animated blocking, cameras, references and prompts. Render there or send the previz back here.
        </p>
        <div className="blender-hero-badges mono"><span>Direct .blend</span><span>No add-on</span><span>Shot-by-shot control</span></div>
      </Stage>

      <div className="create-layout">
        <div className="create-steps">
          <Step n={1} title="Choose your shots" sub="Export a single setup, a complete scene, or the whole film. Original scene and shot numbers always stay intact.">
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
            {scenes && scenes.length > 0 && (
              <>
                <div className="blender-selection-summary">
                  <span><strong>{shotSel.size.toLocaleString()}</strong> shots selected</span>
                  <span>{pickedScenes.length.toLocaleString()} scenes · {pickedSeconds.toLocaleString()}s · {split ? `${pickedScenes.length.toLocaleString()} .blend files` : 'one bundle'}</span>
                  <button className="link-btn mono small" onClick={() => setShotSel(new Set(allShotIds))}>Select entire film</button>
                </div>
                <BlenderShotPicker key={filmId} filmId={filmId} initialSceneId={blenderIntent?.filmId === filmId ? blenderIntent.sceneId : null} acts={acts} scenes={scenes} shotSel={shotSel} setShotSel={setShotSel} importShotId={importShotId} onImportShot={setImportShotId} onSaveScene={saveScene} onSaveShot={saveShot} onUploadAudio={uploadAudio} working={working} />
              </>
            )}
            <Choices label="Media" options={INCLUDE_TAKES} value={takes} onChange={setTakes} />
            <div className="blender-image-controls">
              <div className="blender-image-controls-head"><div><span className="blender-eyebrow">Previz images</span><p className="small dim">Generate one PNG per selected shot. Sketch uses pencil/ink storyboard art; 3D previz uses low-resolution grey blockouts and mannequins.</p></div><button className="btn btn-small btn-primary" disabled={!!working || !shotSel.size || !imageModel} onClick={generateSketches}>{working === 'sketches' ? 'Generating images…' : 'Generate / refresh images'}</button></div>
              <div className="blender-image-control-fields">
                <label>Image style<select value={sketchStyle} onChange={(e) => setSketchStyle(e.target.value)} disabled={!!working}><option value="sketch">Sketch — pencil & ink</option><option value="previz">3D previz — grey blockout</option></select></label>
                <label>Image model<select value={imageModel} onChange={(e) => setImageModel(e.target.value)} disabled={!!working}>{(imageModels?.families || []).filter((f) => f.ready && f.models?.length).map((family) => <optgroup key={family.id} label={`${family.label}${family.remote ? ' · cloud' : ''}`}>{family.models.map((model) => <option key={model} value={model}>{model.split(/[\\/]/).pop()}</option>)}</optgroup>)}</select></label>
              </div>
              {imageModels && !imageModel && <p className="small pink">No image model is ready. Set one up in <button className="link-btn small" onClick={() => go('settings')}>Settings → Setup</button>.</p>}
              {sketchProgress && <div className="blender-progress"><div className="blender-progress-copy small"><span>Generating image {sketchProgress.done}/{sketchProgress.total} with {imageModel.split(/[\\/]/).pop()}</span><span className="mono">{Math.round((sketchProgress.done / sketchProgress.total) * 100)}%</span></div><div className="blender-progress-track"><span style={{ width: `${(sketchProgress.done / sketchProgress.total) * 100}%` }} /></div></div>}
            </div>
            <Choices
              label="Layout"
              options={[
                [false, 'Bundle only', 'Export data and media now; build or open the one-timeline previz later'],
                [true, 'Ready-to-open .blend', 'Directly write scenes/Scene_01.blend, Scene_02.blend… — no add-on or second step']
              ]}
              value={split}
              onChange={setSplit}
            />
            <p className="small dim">Blender sequencer handoff: dialogue audio on channel 1, exact dialogue on channel 3, and scene/shot/animator direction on channel 4. Mute the two text channels when you want a clean render.</p>
          </Step>

          <Step n={2} title="Export" sub={split ? 'Blender writes the ready-to-open scene files now. Media stays linked beside them in the portable bundle instead of being packed into every .blend.' : 'A folder with film.json (everything, as data), the shot list, the media, and the Blender script that builds the previz.'}>
            {exportError && <div className="blender-export-error"><strong>Export did not complete</strong><pre>{exportError}</pre><span className="small dim">The bundle is kept for recovery. Fix the reported scene or take, then export again.</span></div>}
            {current ? (
              <div className="blender-output">
                <div className="blender-output-head">
                  <div>
                    <span className="blender-eyebrow">Latest export</span>
                    <h3>{current.name}</h3>
                    <p className="small dim">{current.scenes} scenes · {current.shots} shots · {current.sceneFiles || 0} .blend files · {current.rendered} rendered</p>
                  </div>
                  <button className="btn btn-small" onClick={() => window.ivstudio.files.reveal({ path: current.dir })}>Show folder</button>
                </div>
                {current.split && !current.blendFiles?.length && <p className="small pink blender-missing-blends">No .blend files are present in this export folder. Export again with “Ready-to-open .blend”; the detailed Blender error will appear above.</p>}
                {current.blendFiles?.length > 0 && (
                  <div className="blend-files">
                    {current.blendFiles.slice(0, 6).map((file) => (
                      <button className="blend-file" key={file} onClick={() => window.ivstudio.files.reveal({ path: file })}>
                        <span className="blend-file-mark mono">.blend</span>
                        <span className="blend-file-name"><strong>{base(file)}</strong><span className="small dim">Ready to open in Blender</span></span>
                        <span className="blend-file-open">↗</span>
                      </button>
                    ))}
                    {current.blendFiles.length > 6 && <p className="small dim">+ {current.blendFiles.length - 6} more scene files in the export folder</p>}
                  </div>
                )}
              </div>
            ) : (
              <div className="blender-output-empty"><span className="mono">.BLEND</span><p className="small dim">Your ready-to-open scene files will appear here.</p></div>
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

          <Step n={3} title="Render or keep directing" sub="Open the editable scenes in Blender, or render each selected shot here and bring the clips back. No add-on is needed for the build.">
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
            {(working === 'build' || working === 'export') && (
              <div className="blender-progress">
                <div className="blender-progress-copy small"><span>{progressText || 'Blender is starting…'}</span>{progressPercent > 0 && <span className="mono">{progressPercent}%</span>}</div>
                <div className="blender-progress-track"><span style={{ width: `${progressPercent || 4}%` }} /></div>
              </div>
            )}
            <p className="small dim">
              {current?.split
                ? 'Split export: Blender writes scenes/Scene_01.blend, Scene_02.blend… — open one, work on it, then “Export to IV Studio” from the add-on’s sidebar (or Check for new renders here).'
                : '“Open it in Blender” builds the scene in Blender’s window instead — move the cameras, then render there (Ctrl+F12) and check for new renders below.'}
            </p>
          </Step>

          <Step n={4} title="Back in Techlit Studio" sub="Upload a video rendered in Blender, or pick up renders from an export folder. Attach a clip to its shot so Film it follows your camera work and blocking.">
            <div className="blender-upload-target">
              <span className="small">Manual upload: <strong>{importTarget ? `Scene ${importTarget.sc.n}, shot ${importTarget.sc.n}.${importTarget.sh.n}` : 'Library only — no shot attached'}</strong></span>
              {importShotId ? <button className="link-btn small" onClick={() => setImportShotId('')}>Clear target</button> : shotSel.size > 0 && <button className="link-btn small" onClick={() => setImportShotId(allShotIds.find((id) => shotSel.has(id)) || '')}>Use first selected shot</button>}
            </div>
            <div className="media-actions">
              <button className="btn btn-small" onClick={sync} disabled={!!working}>
                Check for new renders
              </button>
              <button className="btn btn-small btn-primary" onClick={importVideo} disabled={!!working}>
                Upload rendered video…
              </button>
              {current?.filmId && (
                <button className="btn btn-small btn-primary" onClick={attachAll} disabled={!!working} title="Every clip in this bundle's out folder becomes its shot's guidance video: Film it sends it as <Video 1> and H3 follows its camera move and blocking">
                  {working === 'attach' ? 'Attaching…' : 'Attach all as guidance'}
                </button>
              )}
            </div>
          </Step>
        </div>

        <Summary label="Your Blender round trip" kind="Editable .blend previz" frame={<SummaryFrame aspect={film?.aspect || '16:9'} src={film?.cover ? fileUrl(film.cover) : null} tag="blender" />} facts={facts} action={action} note={status && !status.exe ? (split ? 'Direct .blend export needs Blender. Install it or choose its executable; Bundle only works without it.' : 'Blender itself is only needed for the previz step — exporting works without it.') : null} />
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
                    {r.cameraNote && <span className="dim"> · {r.cameraNote}</span>}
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
