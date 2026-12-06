import { useEffect, useMemo, useState } from 'react'
import Stage from './Stage'
import { ask } from './Confirm'
import { fileUrl } from './edit/model'

// Environments (HY-World 2.0, src/service/worlds.js): every 3D world of the film in one place. The film's
// locations (productions' assets) are listed with their storyboard pictures — generate each one's world here,
// watch its progress bar, and see what's ready. A free-form section takes any picture, and the shelf at the
// bottom manages every world made (show its GLB, delete it). Setup rides the cloud: the first generate
// installs the HY-World pack and the WorldMirror models on the person's own cloud (worlds.status() says where
// that stands and never wakes the GPU); only one world renders at a time.
const base = (p) => String(p || '').split(/[\\/]/).pop()
const stem = (p) => base(p).replace(/\.[^.]+$/, '')
const sameName = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase()

export default function Environments({ notify, go }) {
  const [status, setStatus] = useState(null)
  const [worlds, setWorlds] = useState(null)
  const [films, setFilms] = useState([])
  const [filmId, setFilmId] = useState('')
  const [film, setFilm] = useState(null)
  const [picked, setPicked] = useState({}) // location id -> a picture chosen by hand instead of the location's own
  const [image, setImage] = useState('')
  const [name, setName] = useState('')
  const [running, setRunning] = useState(null) // { key, label } — key is the card showing the progress bar
  const [prog, setProg] = useState(null)

  const load = () => {
    window.ivstudio.worlds.status().then(setStatus).catch(() => {})
    window.ivstudio.worlds.list().then(setWorlds).catch(() => {})
    window.ivstudio.productions.list().then(setFilms).catch(() => {})
  }
  useEffect(() => {
    load()
    const again = () => load()
    window.addEventListener('iv:cloud-changed', again)
    return () => window.removeEventListener('iv:cloud-changed', again)
  }, [])
  // render progress rides a broadcast: { status, progress: { value, max } }
  useEffect(() => window.ivstudio.worlds.onProgress((p) => setProg(p)), [])
  // default to the most recently edited film (the list comes sorted that way)
  useEffect(() => {
    if (!filmId && films.length) setFilmId(films[0].id)
  }, [films])
  useEffect(() => {
    if (!filmId) return setFilm(null)
    window.ivstudio.productions.get(filmId).then(setFilm, () => setFilm(null))
  }, [filmId])

  const pct = prog?.progress ? Math.round((100 * prog.progress.value) / Math.max(1, prog.progress.max)) : null
  const blocked = status && !status.ready && status.blocked

  // a location's world: the newest record made from its picture, or named after it
  const worldFor = (loc) => {
    const pic = picked[loc.id] || (loc.pictures || [])[0]
    return (worlds || []).find((w) => (pic && w.sourceImage === pic) || sameName(w.name, loc.name)) || null
  }

  async function pickFor(loc) {
    const files = await window.ivstudio.files.pick('picture').catch(() => [])
    if (files.length) setPicked((p) => ({ ...p, [loc.id]: files[0] }))
  }
  async function pickCustom() {
    const files = await window.ivstudio.files.pick('picture').catch(() => [])
    if (!files.length) return
    setImage(files[0])
    setName((n) => n || stem(files[0]))
  }

  async function generate(key, imagePath, worldName, label) {
    setRunning({ key, label })
    setProg(null)
    try {
      const world = await window.ivstudio.worlds.generate({ imagePath, name: worldName })
      notify(`“${world.name}” is ready — tell the Blender agent to import it and stage the scene.`)
      if (key === 'custom') {
        setImage('')
        setName('')
      }
    } catch (err) {
      notify(err.message)
    } finally {
      setRunning(null)
      setProg(null)
      load()
    }
  }

  async function remove(w) {
    const ok = await ask({
      title: `Delete the “${w.name}” world?`,
      message: 'Its GLB file is removed from this PC. Generating it again takes a few minutes on the cloud.',
      confirm: 'Delete it'
    })
    if (!ok) return
    try {
      setWorlds(await window.ivstudio.worlds.delete(w.id))
    } catch (err) {
      notify(err.message)
    }
  }

  const locations = useMemo(() => (film?.locations || []).filter((l) => String(l.name || '').trim()), [film])
  const runningBar = (
    <div className="env-bar">
      <div className="bar">
        <span className={pct == null ? 'indeterminate' : ''} style={pct != null ? { width: `${pct}%` } : undefined} />
      </div>
      <span className="mono small dim">{prog ? `${prog.status}${pct != null ? ` · ${pct}%` : ''}` : 'starting…'}</span>
    </div>
  )

  return (
    <div className="environments">
      <Stage art="environments" title="Environments">
        <span className={`cloud-status mono small ${status?.ready ? 'on' : ''}`}>
          <span className="cloud-status-dot" />
          {status == null ? 'Checking…' : status.ready ? 'Cloud ready' : status.state === 'setting-up' ? 'Sets up on the first world' : 'Cloud not set up'}
        </span>
        <button className="btn btn-small" onClick={() => go('cloud')} title="Where the cloud GPU is set up and switched on">
          Cloud page
        </button>
      </Stage>
      <p className="lede">
        Turn each location of your film into a real 3D world.
        <span className="lede-small dim">
          A world is a GLB mesh made from the location’s storyboard picture on your cloud GPU, in two steps: the picture is first repainted as a clean greybox previz (simple matte geometry reconstructs far better than photographic detail), then HY-World 2.0 turns the previz into the mesh. One world serves every shot in that location — generate once, then tell the Blender agent to import it and stage scenes inside it. The first world also installs the pack and models on your cloud (30–60 minutes, once); later worlds take a few minutes each.
        </span>
      </p>
      {blocked && (
        <p className="small pink">
          {status.blocked}{' '}
          <button className="link-btn" onClick={() => go('cloud')}>
            Open the Cloud page
          </button>
        </p>
      )}
      {!blocked && status?.note && <p className="small dim">{status.note}</p>}

      <section className="group">
        <div className="group-head">
          <h2>Your film’s environments</h2>
          {films.length > 0 && (
            <select value={filmId} onChange={(e) => setFilmId(e.target.value)} aria-label="Film">
              {films.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="group-body">
          {films.length === 0 && <p className="small dim">No films yet — make one on the Projects page and its locations appear here.</p>}
          {film && locations.length === 0 && <p className="small dim">“{film.name}” has no locations yet — add them in the film’s breakdown (Projects → the film), with a storyboard picture each.</p>}
          {locations.length > 0 && (
            <div className="env-grid">
              {locations.map((loc) => {
                const pic = picked[loc.id] || (loc.pictures || [])[0]
                const world = worldFor(loc)
                const mine = running?.key === loc.id
                const ready = world?.status === 'success' && world.file
                return (
                  <article key={loc.id} className={`env-card ${ready ? 'ready' : ''}`}>
                    <div className="env-thumb">{pic ? <img src={fileUrl(pic)} alt="" loading="lazy" /> : <span className="small dim">No storyboard picture yet</span>}</div>
                    <div className="env-card-body">
                      <h3>{loc.name}</h3>
                      {loc.description && <p className="small dim env-desc">{loc.description}</p>}
                      {mine ? (
                        runningBar
                      ) : ready ? (
                        <p className="mono small cloud-ok">● World ready</p>
                      ) : world?.status === 'error' ? (
                        <p className="mono small pink" title={world.error}>
                          Last try failed
                        </p>
                      ) : (
                        <p className="mono small dim">No world yet</p>
                      )}
                      <div className="env-card-actions">
                        <button
                          className={`btn ${ready ? 'btn-small' : 'btn-small btn-primary'}`}
                          disabled={!!running || !pic || !!blocked}
                          title={pic ? `Render “${loc.name}” from ${base(pic)} on the cloud` : 'Pick a storyboard picture for this location first'}
                          onClick={() => generate(loc.id, pic, loc.name, loc.name)}
                        >
                          {mine ? 'Generating…' : ready ? 'Regenerate' : 'Generate'}
                        </button>
                        <button className="link-btn" disabled={!!running} onClick={() => pickFor(loc)}>
                          {pic ? 'Other picture' : 'Pick a picture'}
                        </button>
                        {ready && (
                          <button className="link-btn" onClick={() => window.ivstudio.files.reveal({ path: world.file }).catch((e) => notify(e.message))}>
                            Show GLB
                          </button>
                        )}
                      </div>
                      {mine && status?.state !== 'ready' && <p className="small dim">The first world also installs the pack and models on your cloud — this one takes longer.</p>}
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </div>
      </section>

      <section className="group">
        <div className="group-head">
          <h2>Any picture</h2>
        </div>
        <div className="group-body">
          <p className="small dim">A location that isn’t in a film’s breakdown — a panorama, a matte painting, any establishing frame.</p>
          <div className="env-form">
            <button className="btn btn-small" disabled={!!running} onClick={pickCustom}>
              {image ? 'Change picture' : 'Pick a picture'}
            </button>
            {image && (
              <span className="mono small dim env-form-image" title={image}>
                {base(image)}
              </span>
            )}
            <input className="env-form-name" value={name} placeholder="World name (kitchen, street-night…)" onChange={(e) => setName(e.target.value)} aria-label="World name" />
            <button className="btn btn-primary" disabled={!!running || !image || !!blocked} onClick={() => generate('custom', image, name.trim() || stem(image), name.trim() || stem(image))}>
              {running?.key === 'custom' ? 'Generating…' : 'Generate world'}
            </button>
          </div>
          {running?.key === 'custom' && runningBar}
        </div>
      </section>

      <section className="group">
        <div className="group-head">
          <h2>All worlds</h2>
          <p className="mono small dim">{worlds?.length ? `${worlds.length} made` : ''}</p>
        </div>
        <div className="group-body">
          {worlds && worlds.length === 0 && <p className="small dim">Nothing yet — generate a world above.</p>}
          {worlds && worlds.length > 0 && (
            <div className="env-list">
              {worlds.map((w) => (
                <div key={w.id} className="env-row">
                  <span className="env-row-name" title={w.file || w.sourceImage}>
                    {w.name}
                  </span>
                  <span className="mono small dim">{new Date(w.createdAt).toLocaleDateString()}</span>
                  {running?.label === w.name ? (
                    runningBar
                  ) : w.status === 'success' && w.file ? (
                    <>
                      <span className="mono small cloud-ok">ready</span>
                      <button className="link-btn" onClick={() => window.ivstudio.files.reveal({ path: w.file }).catch((e) => notify(e.message))}>
                        Show GLB
                      </button>
                    </>
                  ) : w.status === 'error' ? (
                    <span className="mono small pink" title={w.error}>
                      failed
                    </span>
                  ) : (
                    <span className="mono small dim">interrupted</span>
                  )}
                  <button className="link-btn" disabled={!!running} onClick={() => remove(w)}>
                    Delete
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
